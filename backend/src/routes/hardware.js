// Hardware status, camera access and connection tests.
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { HardwareDevice } from '../models/index.js';
import { HttpError, wrap } from '../middleware/index.js';
import * as camera from '../services/camera.js';
import * as mqttService from '../services/mqttService.js';
import * as simulator from '../services/simulator.js';
import { aiHealth } from '../services/detection.js';
import { getCamera, getSystem } from '../services/settings.js';

const router = Router();

router.get('/status', wrap(async (req, res) => {
  const system = await getSystem();
  res.json({
    operatingMode: system.operatingMode,
    broker: mqttService.brokerStatus(),
    controller: mqttService.deviceStatus(),
    camera: camera.getStatus(),
    simulator: simulator.controls(),
    devices: await HardwareDevice.find({}, { history: { $slice: -20 } }).lean(),
  });
}));

router.get('/camera', wrap(async (req, res) => {
  const settings = await getCamera();
  res.json({ settings, urls: camera.urls(settings), status: camera.getStatus() });
}));

router.get('/camera/capture', wrap(async (req, res) => {
  const frame = await camera.capture();
  res.type('image/jpeg').set('Cache-Control', 'no-store').send(frame);
}));

router.post('/simulator', wrap(async (req, res) => {
  const body = z.object({ rain: z.boolean().optional(), soilFault: z.boolean().optional(), soil: z.number().min(0).max(100).optional() }).parse(req.body);
  if ((await getSystem()).operatingMode !== 'simulation') throw new HttpError(409, 'Simulator controls work only in simulation mode.');
  simulator.setControls(body);
  res.json(simulator.controls());
}));

const tests = {
  async mongodb() {
    const started = Date.now();
    await mongoose.connection.db.admin().ping();
    return { ok: true, message: `Database "${mongoose.connection.name}" answered in ${Date.now() - started} ms.` };
  },
  async mqtt() {
    return mqttService.testBroker((await getSystem()).mqtt);
  },
  async esp32() {
    const device = mqttService.deviceStatus();
    if (!mqttService.brokerStatus().connected) return { ok: false, message: 'The backend is not connected to the MQTT broker.' };
    if (!device.online) return { ok: false, message: 'No heartbeat received from the ESP32 in the last 15 seconds.' };
    return { ok: true, message: `ESP32 online (${device.ip ?? 'IP unknown'}), last heartbeat ${Math.round((Date.now() - device.lastSeen) / 1000)} s ago.` };
  },
  async camera() {
    const status = await camera.check();
    return status.online
      ? { ok: true, message: `ESP32-CAM answered (${status.info?.resolution ?? 'resolution unknown'}).` }
      : { ok: false, message: status.configured ? `No response: ${status.error}.` : status.error };
  },
  async ai() {
    const health = await aiHealth();
    return health.status === 'ok'
      ? { ok: true, message: 'AI service is running with all models loaded.' }
      : { ok: false, message: `AI service is running but models failed to load: ${health.error}` };
  },
};

router.post('/test/:target', wrap(async (req, res) => {
  const target = z.enum(Object.keys(tests)).parse(req.params.target);
  try {
    res.json(await tests[target]());
  } catch (error) {
    res.json({ ok: false, message: `${target === 'ai' ? 'AI service is not reachable' : 'Test failed'}: ${error.cause?.code ?? error.message}` });
  }
}));

router.get('/ai', wrap(async (req, res) => {
  try {
    res.json(await aiHealth());
  } catch {
    res.json({ status: 'offline', error: 'AI service is not reachable.', models: null });
  }
}));

export default router;
