// Send an image to the AI service and store reliable results.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { Detection } from '../models/index.js';
import { emit } from './bus.js';
import * as alerts from './alerts.js';
import { getMode } from './settings.js';
import { DISCLAIMER, SUGGESTIONS } from './suggestions.js';

const LIVE_REPEAT_MS = 30_000;

export async function aiHealth() {
  const response = await fetch(`${env.aiUrl}/health`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json().catch(() => ({}));
  if (body.service !== 'agriculture-ai') throw new Error(`The program at ${env.aiUrl} is not the AI service. Check AI_SERVICE_URL in .env.`);
  return body;
}

async function predict(buffer, fruit) {
  const form = new FormData();
  form.append('fruit', fruit);
  form.append('image', new Blob([buffer]), 'frame.jpg');
  let response;
  try {
    response = await fetch(`${env.aiUrl}/predict`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
  } catch {
    throw Object.assign(new Error('The AI service is not reachable. Check that it is running.'), { status: 503 });
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status >= 500 ? 503 : response.status;
    throw Object.assign(new Error(typeof body.detail === 'string' ? body.detail : 'AI inference failed.'), { status });
  }
  return body;
}

export function describe(record) {
  const data = typeof record.toObject === 'function' ? record.toObject() : record;
  const { imageFile, userId, __v, ...rest } = data;
  return { ...rest, suggestions: SUGGESTIONS[data.diseaseKey] ?? [], disclaimer: DISCLAIMER };
}

const extension = (buffer) => (buffer[0] === 0x89 ? 'png' : buffer.subarray(8, 12).toString() === 'WEBP' ? 'webp' : buffer[0] === 0x42 ? 'bmp' : 'jpg');

export async function analyse(buffer, { fruit, inputSource, live, userId }) {
  const result = await predict(buffer, fruit);
  if (result.status !== 'ok') return { saved: false, result };

  const source = await getMode();
  const response = { ...result, suggestions: SUGGESTIONS[result.diseaseKey] ?? [], disclaimer: DISCLAIMER, analysedAt: new Date() };

  if (live) { // continuous detection: do not store the same finding every few seconds
    const last = await Detection.findOne({ source, inputSource }).sort({ createdAt: -1 }).lean();
    if (last && last.diseaseKey === result.diseaseKey && Date.now() - last.createdAt < LIVE_REPEAT_MS) {
      return { saved: false, result: response };
    }
  }

  const imageFile = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${extension(buffer)}`;
  await fs.mkdir(env.uploadDir, { recursive: true });
  await fs.writeFile(path.join(env.uploadDir, imageFile), buffer);
  const record = await Detection.create({
    source, inputSource, imageFile, userId,
    requestedFruit: fruit,
    fruit: result.fruit,
    fruitConfidence: result.fruitConfidence,
    healthy: result.healthy,
    category: result.category,
    diseaseKey: result.diseaseKey,
    diseaseName: result.disease,
    confidence: result.confidence,
    detections: result.detections,
    fruitBox: result.fruitBox ?? undefined,
    imageWidth: result.imageWidth,
    imageHeight: result.imageHeight,
    modelName: result.model.name,
    modelVersion: result.model.version,
    inferenceMs: result.inferenceMs,
  });
  emit('detection', describe(record));
  if (!result.healthy) {
    await alerts.event(source, `disease_${result.diseaseKey}`, {
      title: `Fruit problem detected: ${result.fruit}`,
      message: `${result.disease} (model confidence ${(result.confidence * 100).toFixed(0)}%).`,
      recommendation: SUGGESTIONS[result.diseaseKey]?.[0],
    });
  }
  return { saved: true, id: record.id, result: response };
}
