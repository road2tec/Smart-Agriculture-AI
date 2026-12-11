import { Router } from 'express';
import { z } from 'zod';
import { HttpError, wrap } from '../middleware/index.js';
import * as camera from '../services/camera.js';
import * as mqttService from '../services/mqttService.js';
import * as pump from '../services/pump.js';
import { getCalibration, getCamera, getSystem, updateCalibration, updateCamera, updateSystem } from '../services/settings.js';
import { switchMode } from '../services/mode.js';
import { emit } from '../services/bus.js';

const router = Router();

const publicSystem = (system) => {
  const { password, ...broker } = system.mqtt;
  return { ...system, mqtt: { ...broker, hasPassword: Boolean(password) } };
};

const pct = z.number().min(0).max(100);

const systemPatch = z.strictObject({
  deviceId: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/).optional(),
  sensorIntervalSec: z.number().int().min(2).max(300).optional(),
  mqtt: z.strictObject({
    host: z.string().regex(/^[A-Za-z0-9.\-:]{1,253}$/, 'Enter a hostname or IP address.').optional(),
    port: z.number().int().min(1).max(65535).optional(),
    username: z.string().max(64).optional(),
    password: z.string().max(128).optional(),
  }).optional(),
  irrigation: z.strictObject({
    startBelow: pct.optional(),
    stopAbove: pct.optional(),
    maxRuntimeSec: z.number().int().min(5).max(1800).optional(),
    cooldownSec: z.number().int().min(10).max(7200).optional(),
    rainSensorEnabled: z.boolean().optional(),
  }).optional(),
  thresholds: z.strictObject({
    soilLow: pct.optional(), soilHigh: pct.optional(),
    tempHigh: z.number().min(-20).max(80).optional(),
    humidityLow: pct.optional(), humidityHigh: pct.optional(),
    phLow: z.number().min(0).max(14).optional(), phHigh: z.number().min(0).max(14).optional(),
    gasHigh: pct.optional(), lightLow: pct.optional(), lightHigh: pct.optional(),
  }).optional(),
});

const ORDERED = [
  ['irrigation', 'startBelow', 'stopAbove', 'Pump start level must be below the stop level.'],
  ['thresholds', 'soilLow', 'soilHigh', 'Low soil threshold must be below the high one.'],
  ['thresholds', 'humidityLow', 'humidityHigh', 'Low humidity threshold must be below the high one.'],
  ['thresholds', 'phLow', 'phHigh', 'Low pH threshold must be below the high one.'],
  ['thresholds', 'lightLow', 'lightHigh', 'Low light threshold must be below the high one.'],
];

router.get('/', wrap(async (req, res) => {
  const [system, cameraSettings, calibration] = await Promise.all([getSystem(), getCamera(), getCalibration()]);
  res.json({ system: publicSystem(system), camera: cameraSettings, calibration });
}));

router.put('/system', wrap(async (req, res) => {
  const patch = systemPatch.parse(req.body);
  const current = await getSystem();
  for (const [group, low, high, message] of ORDERED) {
    const merged = { ...current[group], ...patch[group] };
    if (merged[low] >= merged[high]) throw new HttpError(400, message);
  }
  const system = await updateSystem(patch);
  if (patch.mqtt || patch.deviceId) await mqttService.start();
  const sent = system.operatingMode === 'real' ? await mqttService.publishSettings() : false;
  emit('settings', { version: system.version });
  res.json({ system: publicSystem(system), sentToDevice: sent });
}));

router.put('/mode', wrap(async (req, res) => {
  const { operatingMode } = z.object({ operatingMode: z.enum(['simulation', 'real']) }).parse(req.body);
  await switchMode(operatingMode);
  res.json({ operatingMode, pump: pump.getState(operatingMode) });
}));

router.put('/camera', wrap(async (req, res) => {
  const body = z.strictObject({
    ip: z.string().trim().max(64),
    streamUrl: z.string().trim().max(200).default(''),
    resolution: z.enum(['QVGA', 'VGA', 'SVGA', 'XGA', 'UXGA']).default('VGA'),
  }).parse(req.body);
  try {
    if (body.ip) camera.parseAddress(body.ip);
    if (body.streamUrl) body.streamUrl = camera.validateStreamUrl(body.streamUrl);
  } catch (error) {
    throw new HttpError(400, error.code === 'ERR_INVALID_URL' ? 'That is not a valid address.' : error.message);
  }
  const saved = await updateCamera(body);
  const applied = await camera.applyResolution(saved.resolution);
  await camera.check();
  res.json({ camera: saved, ...applied });
}));

const raw = z.number().min(-32768).max(32767);
const calibrationPatch = z.strictObject({
  soilDryRaw: raw.optional(), soilWetRaw: raw.optional(), soilCalibrated: z.boolean().optional(),
  phNeutralVoltage: z.number().min(0).max(3.6).nullable().optional(),
  phAcidVoltage: z.number().min(0).max(3.6).nullable().optional(),
  phNeutralBuffer: z.number().min(6).max(8).optional(),
  phAcidBuffer: z.number().min(3).max(5).optional(),
  gasCleanRaw: raw.optional(), gasMaxRaw: raw.optional(),
  ldrDarkRaw: z.number().int().min(0).max(4095).optional(),
  ldrBrightRaw: z.number().int().min(0).max(4095).optional(),
  waterThresholdRaw: raw.optional(), waterWetWhenAbove: z.boolean().optional(),
});

router.put('/calibration', wrap(async (req, res) => {
  const patch = calibrationPatch.parse(req.body);
  const merged = { ...(await getCalibration()), ...patch };
  if (Math.abs(merged.soilDryRaw - merged.soilWetRaw) < 1000) throw new HttpError(400, 'Dry and wet soil readings are too close. Repeat the calibration.');
  if (merged.gasMaxRaw <= merged.gasCleanRaw) throw new HttpError(400, 'Gas maximum must be above the clean-air value.');
  if (Math.abs(merged.ldrDarkRaw - merged.ldrBrightRaw) < 200) throw new HttpError(400, 'Dark and bright light readings are too close.');
  if (merged.phNeutralVoltage != null && merged.phAcidVoltage != null && Math.abs(merged.phNeutralVoltage - merged.phAcidVoltage) < 0.05) {
    throw new HttpError(400, 'The two pH buffer voltages are too close. Check the probe and repeat.');
  }
  const calibration = await updateCalibration(patch);
  const system = await getSystem();
  const sent = system.operatingMode === 'real' ? await mqttService.publishSettings() : false;
  emit('settings', { version: system.version });
  res.json({ calibration, sentToDevice: sent });
}));

export default router;
