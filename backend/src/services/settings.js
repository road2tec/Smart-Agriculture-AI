import { env } from '../config/env.js';
import { CalibrationSettings, CameraSettings, SystemSettings } from '../models/index.js';

const options = { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true };

export const getSystem = () => SystemSettings.findOneAndUpdate(
  { key: 'default' },
  { $setOnInsert: { mqtt: { host: env.mqttHost, port: env.mqttPort, username: env.mqttUsername, password: env.mqttPassword } } },
  options,
).lean();

export const getCamera = () => CameraSettings.findOneAndUpdate({ key: 'default' }, {}, options).lean();
export const getCalibration = () => CalibrationSettings.findOneAndUpdate({ key: 'default' }, {}, options).lean();

export async function getMode() {
  return (await getSystem()).operatingMode;
}

/** Merge a partial update into a singleton document and run full schema validation. */
async function update(Model, getter, patch, bumpVersion) {
  await getter();
  const document = await Model.findOne({ key: 'default' });
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [inner, innerValue] of Object.entries(value)) document.set(`${key}.${inner}`, innerValue);
    } else {
      document.set(key, value);
    }
  }
  if (bumpVersion) document.version += 1;
  await document.save();
  return document.toObject();
}

export const updateSystem = (patch) => update(SystemSettings, getSystem, patch, true);
export const updateCamera = (patch) => update(CameraSettings, getCamera, patch, false);

export async function updateCalibration(patch) {
  const result = await update(CalibrationSettings, getCalibration, patch, false);
  await SystemSettings.updateOne({ key: 'default' }, { $inc: { version: 1 } });
  return result;
}

/** Settings as sent to the ESP32 (no credentials). */
export async function devicePayload() {
  const [system, calibration] = await Promise.all([getSystem(), getCalibration()]);
  const { _id, key, createdAt, updatedAt, __v, ...values } = calibration;
  const { irrigation, thresholds } = system;
  return {
    version: system.version,
    deviceId: system.deviceId,
    sensorIntervalSec: system.sensorIntervalSec,
    irrigation,
    thresholds,
    calibration: values,
  };
}
