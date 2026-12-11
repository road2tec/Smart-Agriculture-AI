import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Detection } from '../models/index.js';
import { HttpError, isImage, upload, wrap } from '../middleware/index.js';
import * as camera from '../services/camera.js';
import { analyse, describe } from '../services/detection.js';
import { listQuery, paginate, scope, sendCsv } from './helpers.js';

const router = Router();
const fruit = z.enum(['auto', 'apple', 'banana']).default('auto');
const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]).default(false);

const query = listQuery.extend({
  fruit: z.enum(['apple', 'banana']).optional(),
  disease: z.string().regex(/^[a-z_]{1,60}$/).optional(),
  healthy: z.enum(['true', 'false']).optional(),
});

async function filterFor(parsed) {
  const filter = await scope(parsed, 'createdAt');
  if (parsed.fruit) filter.fruit = parsed.fruit;
  if (parsed.disease) filter.diseaseKey = parsed.disease;
  if (parsed.healthy) filter.healthy = parsed.healthy === 'true';
  return filter;
}

router.post('/analyze', upload.single('image'), wrap(async (req, res) => {
  const body = z.object({ fruit, inputSource: z.enum(['webcam', 'upload', 'esp32cam']).default('upload'), live: flag }).parse(req.body ?? {});
  if (!req.file) throw new HttpError(400, 'No image was uploaded.');
  if (!isImage(req.file.buffer)) throw new HttpError(415, 'Only JPEG, PNG, WEBP or BMP images are accepted.');
  res.json(await analyse(req.file.buffer, { ...body, userId: req.userId }));
}));

router.post('/analyze-camera', wrap(async (req, res) => {
  const body = z.object({ fruit, live: flag }).parse(req.body ?? {});
  const frame = await camera.capture();
  const outcome = await analyse(frame, { ...body, inputSource: 'esp32cam', userId: req.userId });
  res.json({ ...outcome, image: `data:image/jpeg;base64,${frame.toString('base64')}` });
}));

router.get('/', wrap(async (req, res) => {
  const parsed = query.parse(req.query);
  const page = await paginate(Detection, await filterFor(parsed), { createdAt: -1 }, parsed);
  res.json({ ...page, items: page.items.map(describe) });
}));

router.get('/export.csv', wrap(async (req, res) => {
  const filter = await filterFor(query.parse(req.query));
  const cursor = Detection.find(filter).sort({ createdAt: -1 }).lean().cursor();
  await sendCsv(res, `disease-detections-${filter.source}.csv`,
    ['timestamp', 'source', 'input', 'fruit', 'healthy', 'condition', 'confidence', 'fruit_confidence', 'model_version'], cursor,
    (d) => [d.createdAt, d.source, d.inputSource, d.fruit, d.healthy, d.diseaseName, d.confidence, d.fruitConfidence, d.modelVersion]);
}));

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id.');

router.get('/:id/image', wrap(async (req, res) => {
  const record = await Detection.findById(objectId.parse(req.params.id)).lean();
  if (!record) throw new HttpError(404, 'Detection not found.');
  const file = path.join(env.uploadDir, path.basename(record.imageFile));
  await fs.access(file).catch(() => { throw new HttpError(404, 'The image file is missing.'); });
  res.sendFile(file, { dotfiles: 'allow' });
}));

router.delete('/:id', wrap(async (req, res) => {
  const record = await Detection.findByIdAndDelete(objectId.parse(req.params.id));
  if (!record) throw new HttpError(404, 'Detection not found.');
  await fs.rm(path.join(env.uploadDir, path.basename(record.imageFile)), { force: true });
  res.json({ ok: true });
}));

export default router;
