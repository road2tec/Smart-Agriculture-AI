import { Router } from 'express';
import { z } from 'zod';
import { IrrigationLog } from '../models/index.js';
import { HttpError, wrap } from '../middleware/index.js';
import * as mqttService from '../services/mqttService.js';
import * as pump from '../services/pump.js';
import * as simulator from '../services/simulator.js';
import { getSystem, updateSystem } from '../services/settings.js';
import { emit } from '../services/bus.js';
import { listQuery, paginate, scope } from './helpers.js';

const router = Router();

router.get('/status', wrap(async (req, res) => {
  const system = await getSystem();
  const device = mqttService.deviceStatus();
  res.json({
    source: system.operatingMode,
    config: system.irrigation,
    pump: pump.getState(system.operatingMode),
    deviceOnline: system.operatingMode === 'simulation' ? true : device.online,
    settingsSynced: system.operatingMode === 'simulation' ? true : device.settingsVersion === system.version,
  });
}));

const FAILURES = {
  broker_disconnected: [503, 'The MQTT broker is not connected.'],
  device_offline: [503, 'The ESP32 is offline, so the command was not sent.'],
  timeout: [504, 'The ESP32 did not acknowledge the command. The pump state is unconfirmed.'],
};

router.post('/pump', wrap(async (req, res) => {
  const { action } = z.object({ action: z.enum(['ON', 'OFF']) }).parse(req.body);
  const { operatingMode } = await getSystem();
  const result = operatingMode === 'simulation' ? await simulator.command(action) : await mqttService.sendPumpCommand(action);
  if (!result.acknowledged) {
    const [status, message] = FAILURES[result.reason] ?? [502, 'The command failed.'];
    throw new HttpError(status, message);
  }
  if (!result.accepted) throw new HttpError(409, `The controller refused the command: ${result.reason.replaceAll('_', ' ')}.`);
  res.json({ ...result, pump: pump.getState(operatingMode) });
}));

router.put('/mode', wrap(async (req, res) => {
  const { mode } = z.object({ mode: z.enum(['auto', 'manual']) }).parse(req.body);
  const system = await updateSystem({ irrigation: { mode } });
  const sent = system.operatingMode === 'real' ? await mqttService.publishSettings() : true;
  emit('settings', { version: system.version });
  res.json({ config: system.irrigation, sentToDevice: sent });
}));

router.get('/logs', wrap(async (req, res) => {
  const parsed = listQuery.parse(req.query);
  res.json(await paginate(IrrigationLog, await scope(parsed, 'startedAt'), { startedAt: -1 }, parsed));
}));

export default router;
