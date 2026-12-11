import { Router } from 'express';
import { z } from 'zod';
import { SensorReading } from '../models/index.js';
import { wrap } from '../middleware/index.js';
import { getLatest } from '../services/ingest.js';
import { getMode } from '../services/settings.js';
import { listQuery, paginate, scope, sendCsv } from './helpers.js';

const router = Router();

const METRICS = { soil: 'percent', temperature: 'value', humidity: 'value', ph: 'value', gas: 'percent', light: 'percent', water: 'wet' };
const query = listQuery.extend({ sensor: z.enum(Object.keys(METRICS)).optional() });

async function filterFor(parsed) {
  const filter = await scope(parsed, 'timestamp');
  if (parsed.sensor) filter[`${parsed.sensor}.valid`] = true;
  return filter;
}

router.get('/latest', wrap(async (req, res) => {
  const mode = await getMode();
  // Only a live reading is "latest"; stored history must not look current.
  res.json({ source: mode, reading: getLatest(mode) });
}));

router.get('/', wrap(async (req, res) => {
  const parsed = query.parse(req.query);
  res.json(await paginate(SensorReading, await filterFor(parsed), { timestamp: -1 }, parsed));
}));

router.get('/export.csv', wrap(async (req, res) => {
  const parsed = query.parse(req.query);
  const filter = await filterFor(parsed);
  const sensors = parsed.sensor ? [parsed.sensor] : Object.keys(METRICS);
  const cursor = SensorReading.find(filter).sort({ timestamp: -1 }).limit(200_000).lean().cursor();
  await sendCsv(res, `sensor-readings-${filter.source}.csv`, ['timestamp', 'source', 'device', ...sensors.map((s) => `${s}_${METRICS[s]}`)], cursor,
    (r) => [r.timestamp, r.source, r.deviceId, ...sensors.map((s) => (r[s]?.valid ? r[s][METRICS[s]] : null))]);
}));

export default router;
