// Validation and storage of sensor readings (from MQTT or the simulator).
import { z } from 'zod';
import { SensorReading } from '../models/index.js';
import { emit } from './bus.js';
import * as alerts from './alerts.js';
import { getSystem } from './settings.js';

const num = z.number().finite().nullish();
const measurement = z.object({
  raw: num, voltage: num, value: num, percent: num,
  state: z.string().max(24).nullish(),
  valid: z.boolean(),
  calibrated: z.boolean().nullish(),
  wet: z.boolean().nullish(),
  warmingUp: z.boolean().nullish(),
});

export const sensorPayload = z.object({
  deviceId: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  bootId: z.string().max(32).optional(),
  seq: z.number().int().nonnegative().optional(),
  uptimeMs: z.number().nonnegative().optional(),
  epoch: z.number().nonnegative().optional(),
  soil: measurement,
  temperature: measurement,
  humidity: measurement,
  ph: measurement,
  gas: measurement,
  light: measurement,
  water: measurement,
});

const ranges = {
  soil: ['percent', 0, 100],
  temperature: ['value', -40, 80],
  humidity: ['value', 0, 100],
  ph: ['value', 0, 14],
  gas: ['percent', 0, 100],
  light: ['percent', 0, 100],
};

/** Drop values that are invalid or physically impossible so they never reach charts. */
export function sanitise(payload) {
  const clean = { ...payload };
  for (const key of ['soil', 'temperature', 'humidity', 'ph', 'gas', 'light', 'water']) {
    const entry = Object.fromEntries(Object.entries(payload[key]).filter(([, v]) => v !== null && v !== undefined));
    const range = ranges[key];
    if (range) {
      const [field, min, max] = range;
      if (entry[field] !== undefined && (entry[field] < min || entry[field] > max)) entry.valid = false;
      if (!entry.valid) {
        delete entry.value;
        delete entry.percent;
      }
    } else if (!entry.valid) {
      delete entry.wet;
    }
    clean[key] = entry;
  }
  return clean;
}

const latest = { real: null, simulation: null };

export const getLatest = (source) => latest[source];
export const clearLatest = (source) => { latest[source] = null; };

export async function ingestReading(source, payload) {
  const data = sanitise(payload);
  const { epoch, ...fields } = data;
  const document = { ...fields, source, timestamp: new Date() };
  if (epoch > 1_700_000_000) document.deviceTime = new Date(epoch * 1000);
  let saved;
  try {
    saved = (await SensorReading.create(document)).toObject();
  } catch (error) {
    if (error.code === 11000) return null; // duplicate delivery
    throw error;
  }
  latest[source] = saved;
  emit('sensor', saved);
  await alerts.evaluateReading(source, saved, await getSystem());
  return saved;
}
