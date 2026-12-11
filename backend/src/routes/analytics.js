// Aggregations over stored records only; nothing is synthesised.
import { Router } from 'express';
import { z } from 'zod';
import { Alert, Detection, IrrigationLog, SensorReading } from '../models/index.js';
import { wrap } from '../middleware/index.js';
import * as camera from '../services/camera.js';
import * as mqttService from '../services/mqttService.js';
import * as pump from '../services/pump.js';
import { getLatest } from '../services/ingest.js';
import { getSystem } from '../services/settings.js';
import { describe } from '../services/detection.js';
import { scope } from './helpers.js';

const router = Router();

const timezone = z.string().max(64).default('UTC').refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Unknown time zone.');

const query = z.object({
  source: z.enum(['real', 'simulation']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  tz: timezone,
});

async function range(req, field, days = 7) {
  const parsed = query.parse(req.query);
  const to = parsed.to ?? new Date();
  const from = parsed.from ?? new Date(to - days * 86_400_000);
  return { filter: await scope({ ...parsed, from, to }, field), from, to, tz: parsed.tz };
}

/** Bucket size that keeps a chart at a few hundred points. */
export function bucketFor(from, to) {
  const hours = (to - from) / 3_600_000;
  if (hours <= 2) return { unit: 'minute', binSize: 1 };
  if (hours <= 12) return { unit: 'minute', binSize: 5 };
  if (hours <= 48) return { unit: 'minute', binSize: 15 };
  if (hours <= 24 * 10) return { unit: 'hour', binSize: 1 };
  if (hours <= 24 * 60) return { unit: 'hour', binSize: 6 };
  return { unit: 'day', binSize: 1 };
}

router.get('/sensors', wrap(async (req, res) => {
  const { filter, from, to, tz } = await range(req, 'timestamp', 1);
  const bucket = bucketFor(from, to);
  const metric = (name, field) => ({ $avg: { $cond: [{ $eq: [`$${name}.valid`, true] }, `$${name}.${field}`, null] } });
  const rows = await SensorReading.aggregate([
    { $match: filter },
    {
      $group: {
        _id: { $dateTrunc: { date: '$timestamp', ...bucket, timezone: tz } },
        temperature: metric('temperature', 'value'),
        humidity: metric('humidity', 'value'),
        soil: metric('soil', 'percent'),
        ph: metric('ph', 'value'),
        gas: metric('gas', 'percent'),
        light: metric('light', 'percent'),
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]).allowDiskUse(true);
  res.json({ source: filter.source, bucket, points: rows.map(({ _id, ...values }) => ({ time: _id, ...values })) });
}));

router.get('/irrigation', wrap(async (req, res) => {
  const { filter, tz } = await range(req, 'startedAt', 14);
  const rows = await IrrigationLog.aggregate([
    { $match: filter },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$startedAt', timezone: tz } },
        runs: { $sum: 1 },
        seconds: { $sum: { $ifNull: ['$durationSec', 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  res.json({ source: filter.source, days: rows.map((r) => ({ date: r._id, runs: r.runs, minutes: +(r.seconds / 60).toFixed(2) })) });
}));

router.get('/diseases', wrap(async (req, res) => {
  const { filter, tz } = await range(req, 'createdAt', 30);
  const [result] = await Detection.aggregate([
    { $match: filter },
    {
      $facet: {
        health: [{ $group: { _id: '$healthy', count: { $sum: 1 } } }],
        byFruit: [{ $group: { _id: { fruit: '$fruit', healthy: '$healthy' }, count: { $sum: 1 } } }],
        daily: [
          { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, healthy: { $sum: { $cond: ['$healthy', 1, 0] } }, affected: { $sum: { $cond: ['$healthy', 0, 1] } } } },
          { $sort: { _id: 1 } },
        ],
      },
    },
  ]);
  const count = (healthy) => result.health.find((h) => h._id === healthy)?.count ?? 0;
  const forFruit = (fruit) => [['Healthy', true], ['Unhealthy', false]]
    .map(([name, healthy]) => ({ name, count: result.byFruit.find((d) => d._id.fruit === fruit && d._id.healthy === healthy)?.count ?? 0 }))
    .filter((d) => d.count);
  res.json({
    source: filter.source,
    healthy: count(true),
    affected: count(false),
    apple: forFruit('apple'),
    banana: forFruit('banana'),
    daily: result.daily.map((d) => ({ date: d._id, healthy: d.healthy, affected: d.affected, total: d.healthy + d.affected })),
  });
}));

router.get('/dashboard', wrap(async (req, res) => {
  const system = await getSystem();
  const source = system.operatingMode;
  const [total, healthy, detections, alerts, activeAlerts] = await Promise.all([
    Detection.countDocuments({ source }),
    Detection.countDocuments({ source, healthy: true }),
    Detection.find({ source }).sort({ createdAt: -1 }).limit(5).lean(),
    Alert.find({ source }).sort({ createdAt: -1 }).limit(6).lean(),
    Alert.countDocuments({ source, active: true }),
  ]);
  res.json({
    source,
    reading: getLatest(source),
    pump: pump.getState(source),
    controller: mqttService.deviceStatus(),
    broker: mqttService.brokerStatus(),
    camera: camera.getStatus(),
    scans: { total, healthy, affected: total - healthy },
    detections: detections.map(describe),
    alerts,
    activeAlerts,
    irrigation: system.irrigation,
  });
}));

export default router;
