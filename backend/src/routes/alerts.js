import { Router } from 'express';
import { z } from 'zod';
import { Alert } from '../models/index.js';
import { HttpError, wrap } from '../middleware/index.js';
import { getMode } from '../services/settings.js';
import { emit } from '../services/bus.js';
import { listQuery, paginate, scope } from './helpers.js';

const router = Router();

router.get('/', wrap(async (req, res) => {
  const parsed = listQuery.extend({ active: z.enum(['true', 'false']).optional() }).parse(req.query);
  const filter = await scope(parsed, 'createdAt');
  if (parsed.active) filter.active = parsed.active === 'true';
  const page = await paginate(Alert, filter, { createdAt: -1 }, parsed);
  const unread = await Alert.countDocuments({ source: filter.source, acknowledged: false });
  res.json({ ...page, unread });
}));

router.post('/read-all', wrap(async (req, res) => {
  await Alert.updateMany({ source: await getMode(), acknowledged: false }, { acknowledged: true });
  emit('alert:read', {});
  res.json({ ok: true });
}));

router.post('/:id/read', wrap(async (req, res) => {
  const id = z.string().regex(/^[a-f0-9]{24}$/i).parse(req.params.id);
  const alert = await Alert.findByIdAndUpdate(id, { acknowledged: true }, { returnDocument: 'after' });
  if (!alert) throw new HttpError(404, 'Alert not found.');
  emit('alert:read', {});
  res.json(alert);
}));

export default router;
