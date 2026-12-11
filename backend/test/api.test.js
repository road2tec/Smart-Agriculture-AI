// Integration tests: real MongoDB (throw-away database), real MQTT broker (in process),
// a fake ESP32, a fake ESP32-CAM and a stub AI service.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import { Server } from 'socket.io';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await wait(50);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64), Buffer.from([0xff, 0xd9])]);
let aiResult;
const aiStub = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url === '/health' ? { service: 'agriculture-ai', status: 'ok' } : aiResult));
  });
});
const cameraStub = http.createServer((req, res) => {
  if (req.url === '/capture') return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(JPEG);
  return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true,"resolution":"VGA"}');
});

let broker; let brokerServer; let device; let api; let apiServer; let io; let base; let token; let uploads; let cameraAddress;
const commands = [];
const settingsMessages = [];
let behaviour = 'accept';

before(async () => {
  broker = await Aedes.createBroker();
  brokerServer = net.createServer(broker.handle);
  const mqttPort = await listen(brokerServer);
  const aiPort = await listen(aiStub);
  cameraAddress = `127.0.0.1:${await listen(cameraStub)}`;
  uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'agri-test-'));
  Object.assign(process.env, {
    MONGODB_URI: `mongodb://127.0.0.1:27017/smart_agriculture_test_${process.pid}`,
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    MQTT_HOST: '127.0.0.1', MQTT_PORT: String(mqttPort), MQTT_USERNAME: '', MQTT_PASSWORD: '',
    AI_SERVICE_URL: `http://127.0.0.1:${aiPort}`,
    UPLOAD_DIR: uploads,
  });
  const { env } = await import('../src/config/env.js');
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 4000 });
  const { ALL_MODELS } = await import('../src/models/index.js');
  for (const model of ALL_MODELS) await model.syncIndexes();
  const { createApp } = await import('../src/app.js');
  const bus = await import('../src/services/bus.js');
  api = {
    mqtt: await import('../src/services/mqttService.js'),
    simulator: await import('../src/services/simulator.js'),
  };
  apiServer = http.createServer(createApp());
  io = new Server(apiServer);
  bus.attach(io);
  base = `http://127.0.0.1:${await listen(apiServer)}`;
  await api.mqtt.start();
  await until(() => api.mqtt.brokerStatus().connected, 'backend MQTT connection');

  device = await mqtt.connectAsync(`mqtt://127.0.0.1:${mqttPort}`);
  await device.subscribeAsync(['agriculture/pump/control', 'agriculture/settings']);
  device.on('message', (topic, payload) => {
    const message = JSON.parse(payload.toString());
    if (topic === 'agriculture/settings') return settingsMessages.push(message);
    commands.push(message);
    if (behaviour === 'silent') return undefined;
    const accepted = behaviour === 'accept';
    const on = accepted && message.action === 'ON';
    if (accepted) device.publish('agriculture/pump/status', JSON.stringify({ deviceId: 'esp32-main', on, mode: 'manual', reason: on ? 'user_on' : 'user_off' }));
    return device.publish('agriculture/pump/ack', JSON.stringify({ deviceId: 'esp32-main', commandId: message.commandId, accepted, reason: accepted ? 'ok' : 'rain_detected', on }));
  });
});

after(async () => {
  await api.simulator.stop();
  await api.mqtt.stop();
  await device.endAsync(true);
  io.close();
  apiServer.close();
  aiStub.close();
  cameraStub.close();
  await new Promise((resolve) => broker.close(resolve));
  brokerServer.close();
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
  await fs.rm(uploads, { recursive: true, force: true });
});

async function call(method, url, body, auth = token) {
  const isForm = body instanceof FormData;
  const response = await fetch(base + url, {
    method,
    headers: { ...(auth && { Authorization: `Bearer ${auth}` }), ...(body && !isForm && { 'Content-Type': 'application/json' }) },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const type = response.headers.get('content-type') ?? '';
  return { status: response.status, body: type.includes('json') ? await response.json() : await response.text() };
}

const heartbeat = (sessionId = 'sess-1') => device.publishAsync('agriculture/heartbeat', JSON.stringify({ deviceId: 'esp32-main', sessionId, ip: '192.168.1.40', rssi: -50 }));
const sample = (seq, extra = {}) => ({
  deviceId: 'esp32-main', bootId: 'boot1', seq,
  soil: { raw: 18000, percent: 22, valid: true, calibrated: true, state: 'dry' },
  temperature: { value: 39.5, valid: true }, humidity: { value: 55, valid: true },
  ph: { voltage: 2.4, valid: false, calibrated: false, state: 'uncalibrated' },
  gas: { raw: 5000, percent: 20, valid: true, warmingUp: false },
  light: { raw: 2000, percent: 50, valid: true },
  water: { raw: 100, wet: false, valid: true },
  ...extra,
});

describe('API', () => {
  test('health check reports each dependency', async () => {
    const { status, body } = await call('GET', '/api/health', undefined, null);
    assert.equal(status, 200);
    assert.deepEqual(body, { service: 'agriculture-backend', status: 'ok', database: 'connected', mqtt: 'connected', ai: 'ok' });
  });

  test('authentication: first account only, hashed password, protected routes', async () => {
    assert.equal((await call('GET', '/api/sensors', undefined, null)).status, 401);
    assert.equal((await call('GET', '/api/sensors', undefined, 'garbage')).status, 401);
    assert.equal((await call('GET', '/api/auth/status', undefined, null)).body.needsSetup, true);
    assert.equal((await call('POST', '/api/auth/register', { name: 'Farmer', email: 'f@example.com', password: 'short' }, null)).status, 400);
    const created = await call('POST', '/api/auth/register', { name: 'Farmer', email: 'f@example.com', password: 'password123' }, null);
    assert.equal(created.status, 201);
    assert.equal((await call('POST', '/api/auth/register', { name: 'Other', email: 'o@example.com', password: 'password123' }, null)).status, 403);
    assert.equal((await call('POST', '/api/auth/login', { email: 'f@example.com', password: 'wrongpass' }, null)).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { email: { $ne: null }, password: 'x' }, null)).status, 400);
    token = (await call('POST', '/api/auth/login', { email: 'F@Example.com', password: 'password123' }, null)).body.token;
    assert.ok(token);
    const stored = await mongoose.connection.db.collection('users').findOne();
    assert.match(stored.passwordHash, /^\$2[aby]\$12\$/);
    assert.equal((await call('GET', '/api/auth/me')).body.email, 'f@example.com');
    assert.equal((await call('PATCH', '/api/auth/me', { name: 'New Name', email: 'f@example.com' })).body.name, 'New Name');
    assert.equal((await call('POST', '/api/auth/password', { currentPassword: 'nope', newPassword: 'password456' })).status, 400);
  });

  test('settings are validated and the broker password is never returned', async () => {
    assert.equal((await call('PUT', '/api/settings/system', { irrigation: { startBelow: 70, stopAbove: 60 } })).status, 400);
    assert.equal((await call('PUT', '/api/settings/system', { irrigation: { maxRuntimeSec: 99999 } })).status, 400);
    assert.equal((await call('PUT', '/api/settings/system', { operatingMode: 'real' })).status, 400);
    assert.equal((await call('PUT', '/api/settings/calibration', { soilDryRaw: 9100, soilWetRaw: 9000 })).status, 400);
    const { body } = await call('GET', '/api/settings');
    assert.equal(body.system.mqtt.password, undefined);
    assert.equal(body.system.operatingMode, 'simulation');
  });

  test('camera address must be local; capture works through the backend', async () => {
    assert.equal((await call('PUT', '/api/settings/camera', { ip: '8.8.8.8' })).status, 400);
    assert.equal((await call('PUT', '/api/settings/camera', { ip: '192.168.1.9/evil' })).status, 400);
    assert.equal((await call('PUT', '/api/settings/camera', { ip: '', streamUrl: 'http://example.com/stream' })).status, 400);
    assert.equal((await call('GET', '/api/hardware/camera/capture')).status, 409);
    const saved = await call('PUT', '/api/settings/camera', { ip: cameraAddress });
    assert.equal(saved.body.applied, true);
    assert.equal((await call('GET', '/api/hardware/camera')).body.status.online, true);
    assert.equal((await call('GET', '/api/hardware/camera/capture')).status, 200);
    assert.equal((await call('POST', '/api/hardware/test/camera')).body.ok, true);
  });

  test('simulation mode: labelled readings, virtual pump, nothing sent over MQTT', async () => {
    api.simulator.reset();
    await api.simulator.tick();
    const latest = (await call('GET', '/api/sensors/latest')).body;
    assert.equal(latest.source, 'simulation');
    assert.equal(latest.reading.source, 'simulation');
    await call('PUT', '/api/irrigation/mode', { mode: 'manual' });
    const on = await call('POST', '/api/irrigation/pump', { action: 'ON' });
    assert.equal(on.status, 200);
    assert.equal(on.body.pump.on, true);
    assert.equal((await call('POST', '/api/irrigation/pump', { action: 'OFF' })).body.pump.on, false);
    await call('POST', '/api/hardware/simulator', { rain: true });
    assert.equal((await call('POST', '/api/irrigation/pump', { action: 'ON' })).status, 409);
    await call('POST', '/api/hardware/simulator', { rain: false });
    await wait(200);
    assert.equal(commands.length, 0, 'simulation must never publish pump commands');
    const logs = (await call('GET', '/api/irrigation/logs')).body;
    assert.equal(logs.total, 1);
    assert.equal(logs.items[0].source, 'simulation');
  });

  test('real mode shows nothing until the hardware reports', async () => {
    assert.equal((await call('PUT', '/api/settings/mode', { operatingMode: 'real' })).status, 200);
    const latest = (await call('GET', '/api/sensors/latest')).body;
    assert.equal(latest.reading, null);
    assert.equal((await call('GET', '/api/sensors')).body.total, 0, 'simulated records are not shown in real mode');
    const refused = await call('POST', '/api/irrigation/pump', { action: 'ON' });
    assert.equal(refused.status, 503);
    assert.equal(commands.length, 0);
  });

  test('MQTT: retained and invalid messages are ignored', async () => {
    const send = (topic, payload, retained) => api.mqtt.handleMessage(topic, Buffer.from(payload), retained);
    assert.equal(await send('agriculture/heartbeat', JSON.stringify({ deviceId: 'esp32-main', sessionId: 'old-session' }), true), false);
    assert.equal(api.mqtt.deviceStatus().online, false);
    assert.equal(await send('agriculture/sensors', 'not json'), false);
    assert.equal(await send('agriculture/sensors', JSON.stringify({ deviceId: 'esp32-main' })), false);
    assert.equal(await send('agriculture/sensors', JSON.stringify(sample(1, { deviceId: 'intruder' }))), false);
    assert.equal(await mongoose.connection.db.collection('sensor_readings').countDocuments({ source: 'real' }), 0);
  });

  test('MQTT: heartbeat, live updates, storage, duplicates and alerts', async () => {
    const live = [];
    const socket = ioClient(base, { auth: { token }, transports: ['websocket'] });
    socket.on('sensor', (data) => live.push(data));
    await new Promise((resolve) => socket.on('connect', resolve));
    await heartbeat();
    await until(() => api.mqtt.deviceStatus().online, 'device online');
    await until(() => settingsMessages.length > 0, 'settings sent to device');
    assert.equal(settingsMessages.at(-1).mqtt, undefined, 'no credentials in device settings');
    await device.publishAsync('agriculture/sensors', JSON.stringify(sample(1)));
    await device.publishAsync('agriculture/sensors', JSON.stringify(sample(1)));
    await device.publishAsync('agriculture/sensors', JSON.stringify(sample(2, { humidity: { value: 250, valid: true } })));
    await until(() => live.length >= 2, 'socket updates');
    await wait(300);
    socket.close();
    const { body } = await call('GET', '/api/sensors');
    assert.equal(body.total, 2, 'duplicate delivery stored once');
    assert.equal(body.items[0].humidity.valid, false, 'impossible value is marked invalid');
    assert.equal(body.items[0].humidity.value, undefined);
    assert.equal(body.items[1].ph.value, undefined, 'no pH value without calibration');
    const alerts = (await call('GET', '/api/alerts?active=true')).body.items.map((a) => a.type);
    assert.ok(alerts.includes('temp_high') && alerts.includes('soil_low'), alerts.join());
    assert.equal(alerts.filter((t) => t === 'temp_high').length, 1);
  });

  test('pump commands: acknowledged, refused and timed out', async () => {
    await heartbeat();
    behaviour = 'accept';
    const on = await call('POST', '/api/irrigation/pump', { action: 'ON' });
    assert.equal(on.status, 200);
    assert.equal(commands.at(-1).sessionId, 'sess-1');
    assert.ok(commands.at(-1).commandId);
    await until(async () => (await call('GET', '/api/irrigation/status')).body.pump.on, 'confirmed pump on');
    await call('POST', '/api/irrigation/pump', { action: 'OFF' });
    behaviour = 'refuse';
    const refused = await call('POST', '/api/irrigation/pump', { action: 'ON' });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /rain detected/);
    behaviour = 'silent';
    const result = await api.mqtt.sendPumpCommand('ON', 400);
    assert.deepEqual(result, { acknowledged: false, reason: 'timeout' });
    assert.equal((await call('GET', '/api/irrigation/status')).body.pump.on, false, 'unacknowledged command does not show ON');
    behaviour = 'accept';
    const logs = (await call('GET', '/api/irrigation/logs')).body;
    assert.equal(logs.total, 1);
    assert.equal(logs.items[0].open, false);
  });

  test('offline irrigation runs are logged when the device reconnects', async () => {
    await api.mqtt.handleMessage('agriculture/pump/status', Buffer.from(JSON.stringify({ deviceId: 'esp32-main', event: 'offline_run', mode: 'auto', startReason: 'soil_dry', stopReason: 'soil_wet_enough', durationSec: 42, secondsAgo: 100 })));
    const [newest, previous] = (await call('GET', '/api/irrigation/logs')).body.items;
    const offline = [newest, previous].find((l) => l.recordedOffline);
    assert.equal(offline.durationSec, 42);
  });

  test('hardware disconnection raises an alert and clears live values', async () => {
    await device.publishAsync('agriculture/hardware/status', JSON.stringify({ deviceId: 'esp32-main', online: false }));
    await until(() => !api.mqtt.deviceStatus().online, 'device offline');
    await wait(200);
    assert.equal((await call('GET', '/api/sensors/latest')).body.reading, null);
    assert.equal((await call('GET', '/api/irrigation/status')).body.pump.known, false);
    const types = (await call('GET', '/api/alerts?active=true')).body.items.map((a) => a.type);
    assert.ok(types.includes('device_offline'));
    assert.equal((await call('POST', '/api/hardware/test/esp32')).body.ok, false);
    assert.equal((await call('POST', '/api/hardware/test/mqtt')).body.ok, true);
    assert.equal((await call('POST', '/api/hardware/test/mongodb')).body.ok, true);
  });

  test('detections: validation, storage, filtering, image, CSV and unreliable results', async () => {
    const form = (buffer, fields = {}) => {
      const data = new FormData();
      Object.entries(fields).forEach(([k, v]) => data.append(k, v));
      data.append('image', new Blob([buffer]), 'x.jpg');
      return data;
    };
    assert.equal((await call('POST', '/api/detections/analyze', form(Buffer.from('hello world, not an image')))).status, 415);
    assert.equal((await call('POST', '/api/detections/analyze', form(JPEG, { fruit: 'mango' }))).status, 400);

    aiResult = { status: 'unreliable', reason: 'low_confidence', message: 'Unable to identify reliably. Please capture a clearer image.' };
    const unsure = await call('POST', '/api/detections/analyze', form(JPEG));
    assert.equal(unsure.body.saved, false);

    aiResult = { status: 'ok', fruit: 'apple', fruitConfidence: 0.9, healthy: false, category: 'unhealthy', diseaseKey: 'apple_unhealthy', disease: 'Unhealthy', confidence: 0.91, detections: [], imageWidth: 200, imageHeight: 200, model: { name: 'stub', version: '1' }, inferenceMs: 5 };
    const saved = await call('POST', '/api/detections/analyze', form(JPEG, { fruit: 'apple', inputSource: 'webcam' }));
    assert.equal(saved.body.saved, true);
    assert.ok(saved.body.result.suggestions.length);
    const repeat = await call('POST', '/api/detections/analyze', form(JPEG, { inputSource: 'webcam', live: 'true' }));
    assert.equal(repeat.body.saved, false, 'live mode does not store the same finding repeatedly');
    const camera = await call('POST', '/api/detections/analyze-camera', { fruit: 'auto' });
    assert.equal(camera.body.saved, true);
    assert.match(camera.body.image, /^data:image\/jpeg;base64,/);

    assert.equal((await call('GET', '/api/detections?fruit=apple&disease=apple_unhealthy')).body.total, 2);
    assert.equal((await call('GET', '/api/detections?fruit=banana')).body.total, 0);
    assert.equal((await call('GET', '/api/detections?source=simulation')).body.total, 0);
    assert.equal((await call('GET', `/api/detections/${saved.body.id}/image`)).status, 200);
    const csv = await call('GET', '/api/detections/export.csv');
    assert.match(csv.body, /timestamp,source,input,fruit/);
    assert.equal(csv.body.trim().split('\r\n').length, 3);
    assert.equal((await call('DELETE', `/api/detections/${saved.body.id}`)).status, 200);
    assert.equal((await call('GET', `/api/detections/${saved.body.id}/image`)).status, 404);
    assert.equal((await call('GET', '/api/detections/not-an-id/image')).status, 400);
  });

  test('analytics and exports use stored records', async () => {
    const sensors = (await call('GET', '/api/analytics/sensors?tz=Asia/Kolkata')).body;
    assert.equal(sensors.source, 'real');
    assert.ok(sensors.points.length >= 1);
    assert.equal(sensors.points[0].ph, null);
    assert.equal(sensors.points.reduce((n, p) => n + p.count, 0), 2);
    const irrigation = (await call('GET', '/api/analytics/irrigation')).body;
    assert.equal(irrigation.days.reduce((n, d) => n + d.runs, 0), 2);
    const diseases = (await call('GET', '/api/analytics/diseases')).body;
    assert.equal(diseases.affected, 1);
    assert.equal(diseases.apple[0].name, 'Unhealthy');
    const dashboard = (await call('GET', '/api/analytics/dashboard')).body;
    assert.equal(dashboard.scans.total, 1);
    assert.equal((await call('GET', '/api/analytics/sensors?tz=Nowhere/City')).status, 400);
    const csv = await call('GET', '/api/sensors/export.csv?sensor=temperature');
    assert.equal(csv.body.trim().split('\r\n').length, 3);
    assert.equal((await call('POST', '/api/alerts/read-all')).status, 200);
    assert.equal((await call('GET', '/api/alerts')).body.unread, 0);
  });

  test('unknown routes return 404 JSON', async () => {
    const { status, body } = await call('GET', '/api/nope');
    assert.equal(status, 404);
    assert.equal(body.error, 'Not found.');
  });
});

test('boards can find the laptop on any network', async () => {
  const dgram = await import('node:dgram');
  const discovery = await import('../src/services/discovery.js');
  const { env } = await import('../src/config/env.js');
  const { getCamera, updateCamera } = await import('../src/services/settings.js');
  const port = await discovery.start(0);
  const board = dgram.createSocket('udp4');
  try {
    await updateCamera({ ip: '' });
    const reply = new Promise((resolve) => board.once('message', (data) => resolve(data.toString())));
    board.send('AGRI?controller', port, '127.0.0.1');
    assert.equal(await reply, `AGRI!broker ${env.mqttPort}`);
    board.send('AGRI?camera', port, '127.0.0.1');
    await until(async () => (await getCamera()).ip === '127.0.0.1', 'camera address');
  } finally {
    board.close();
    discovery.stop();
  }
});
