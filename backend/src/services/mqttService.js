// MQTT link to the ESP32 controller.
import crypto from 'node:crypto';
import mqtt from 'mqtt';
import { z } from 'zod';
import { HardwareDevice } from '../models/index.js';
import { emit } from './bus.js';
import * as alerts from './alerts.js';
import * as pump from './pump.js';
import { clearLatest, ingestReading, sensorPayload } from './ingest.js';
import { devicePayload, getSystem } from './settings.js';

export const TOPICS = {
  sensors: 'agriculture/sensors',
  hardwareStatus: 'agriculture/hardware/status',
  pumpStatus: 'agriculture/pump/status',
  pumpControl: 'agriculture/pump/control',
  pumpAck: 'agriculture/pump/ack',
  settings: 'agriculture/settings',
  alerts: 'agriculture/alerts',
  heartbeat: 'agriculture/heartbeat',
};

export const OFFLINE_AFTER_MS = 15_000;
const COMMAND_TIMEOUT_MS = 5_000;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const schemas = {
  [TOPICS.sensors]: sensorPayload,
  [TOPICS.heartbeat]: z.object({
    deviceId: id, sessionId: z.string().min(4).max(32), uptimeMs: z.number().nonnegative().optional(),
    rssi: z.number().optional(), ip: z.string().max(45).optional(), firmware: z.string().max(32).optional(),
    settingsVersion: z.number().int().optional(),
  }),
  [TOPICS.hardwareStatus]: z.object({
    deviceId: id, online: z.boolean(), ip: z.string().max(45).optional(), firmware: z.string().max(32).optional(),
  }),
  [TOPICS.pumpStatus]: z.object({
    deviceId: id,
    event: z.enum(['state', 'offline_run']).default('state'),
    on: z.boolean().optional(),
    mode: z.enum(['auto', 'manual']),
    reason: z.string().max(48).optional(),
    runtimeSec: z.number().min(0).max(86_400).optional(),
    startReason: z.string().max(48).optional(),
    stopReason: z.string().max(48).optional(),
    durationSec: z.number().min(0).max(86_400).optional(),
    secondsAgo: z.number().min(0).max(30 * 86_400).optional(),
  }),
  [TOPICS.pumpAck]: z.object({ deviceId: id, commandId: z.string().max(40), accepted: z.boolean(), reason: z.string().max(48).optional(), on: z.boolean() }),
  [TOPICS.alerts]: z.object({ deviceId: id, type: z.string().max(40), message: z.string().max(200) }),
};

let client = null;
let connected = false;
let lastError = null;
const pending = new Map(); // commandId -> { resolve, timer }
let device = { online: false, sessionId: null, lastSeen: null, ip: null, firmware: null, rssi: null, settingsVersion: null };

export const brokerStatus = () => ({ connected, error: connected ? null : lastError });
export const deviceStatus = () => ({ ...device });

async function setDeviceOnline(online, deviceId) {
  const changed = device.online !== online;
  device.online = online;
  if (!changed) return;
  const update = { $set: { online, lastSeen: device.lastSeen, ip: device.ip, firmware: device.firmware, rssi: device.rssi, type: 'controller' }, $push: { history: { $each: [{ online, at: new Date() }], $slice: -200 } } };
  await HardwareDevice.updateOne({ deviceId }, update, { upsert: true });
  emit('device', deviceStatus());
  if (online) {
    await alerts.resolve('real', 'device_offline');
  } else {
    device.sessionId = null;
    clearLatest('real');
    await pump.markUnknown('real');
    await alerts.raise('real', 'device_offline', { severity: 'critical', title: 'ESP32 disconnected', message: 'No heartbeat from the main controller.' });
  }
}

/** Called periodically by the monitor. */
export async function checkHeartbeat() {
  if (device.online && Date.now() - device.lastSeen > OFFLINE_AFTER_MS) {
    await setDeviceOnline(false, (await getSystem()).deviceId);
  }
}

export async function handleMessage(topic, buffer, retained = false) {
  const schema = schemas[topic];
  if (!schema || buffer.length > 4096) return false;
  let data;
  try {
    data = schema.parse(JSON.parse(buffer.toString('utf8')));
  } catch {
    console.warn(`[mqtt] ignored invalid message on ${topic}`);
    return false;
  }
  const system = await getSystem();
  if (data.deviceId !== system.deviceId) return false;
  // A retained message describes the past; it must not mark hardware as alive.
  if (retained) return false;

  if (topic === TOPICS.heartbeat) {
    const newSession = device.sessionId !== data.sessionId;
    device = { ...device, sessionId: data.sessionId, lastSeen: Date.now(), ip: data.ip ?? device.ip, rssi: data.rssi ?? device.rssi, firmware: data.firmware ?? device.firmware, settingsVersion: data.settingsVersion ?? device.settingsVersion };
    await setDeviceOnline(true, data.deviceId);
    if (system.operatingMode === 'real' && (newSession || (data.settingsVersion !== undefined && data.settingsVersion !== system.version))) {
      await publishSettings();
    }
    emit('device', deviceStatus());
  } else if (topic === TOPICS.hardwareStatus) {
    device.ip = data.ip ?? device.ip;
    device.firmware = data.firmware ?? device.firmware;
    if (!data.online) await setDeviceOnline(false, data.deviceId);
  } else if (topic === TOPICS.sensors) {
    await ingestReading('real', data);
  } else if (topic === TOPICS.pumpStatus) {
    if (data.event === 'offline_run') {
      await pump.recordOfflineRun('real', { durationSec: 0, secondsAgo: 0, ...data });
    } else if (data.on !== undefined) {
      await pump.update('real', data);
    }
  } else if (topic === TOPICS.pumpAck) {
    const waiting = pending.get(data.commandId);
    if (waiting) { // late or duplicate acknowledgements are ignored
      pending.delete(data.commandId);
      clearTimeout(waiting.timer);
      waiting.resolve({ acknowledged: true, accepted: data.accepted, reason: data.reason, on: data.on });
    }
  } else if (topic === TOPICS.alerts) {
    await alerts.event('real', `device_${data.type}`, { title: 'ESP32 alert', message: data.message }, 60_000);
  }
  return true;
}

const publish = (topic, payload, options) => new Promise((resolve, reject) => {
  // Never let the client queue messages while offline: a queued ON could fire much later.
  if (!client || !connected) return reject(new Error('MQTT broker is not connected.'));
  client.publish(topic, JSON.stringify(payload), { qos: 1, ...options }, (error) => (error ? reject(error) : resolve()));
});

export async function publishSettings() {
  if (!connected) return false;
  await publish(TOPICS.settings, await devicePayload(), { retain: true });
  return true;
}

export async function sendPumpCommand(action, timeoutMs = COMMAND_TIMEOUT_MS) {
  if (!connected) return { acknowledged: false, reason: 'broker_disconnected' };
  if (!device.online) return { acknowledged: false, reason: 'device_offline' };
  const { deviceId } = await getSystem();
  const commandId = crypto.randomUUID();
  const result = new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(commandId);
      resolve({ acknowledged: false, reason: 'timeout' });
    }, timeoutMs);
    pending.set(commandId, { resolve, timer });
  });
  // sessionId binds the command to the device's current connection, so a stale ON is rejected.
  await publish(TOPICS.pumpControl, { commandId, deviceId, sessionId: device.sessionId, action }, { retain: false });
  return result;
}

export function brokerUrl({ host, port }) {
  return `mqtt://${host.includes(':') ? `[${host}]` : host}:${port}`;
}

export async function start() {
  await stop();
  const { mqtt: config } = await getSystem();
  client = mqtt.connect(brokerUrl(config), {
    username: config.username || undefined,
    password: config.password || undefined,
    clientId: `agri-backend-${crypto.randomBytes(4).toString('hex')}`,
    reconnectPeriod: 3000,
    connectTimeout: 5000,
    clean: true,
    queueQoSZero: false,
  });
  client.on('connect', () => {
    connected = true;
    lastError = null;
    client.subscribe([TOPICS.sensors, TOPICS.heartbeat, TOPICS.hardwareStatus, TOPICS.pumpStatus, TOPICS.pumpAck, TOPICS.alerts], { qos: 1 });
    emit('broker', brokerStatus());
  });
  client.on('close', () => {
    if (connected) emit('broker', { connected: false });
    connected = false;
  });
  client.on('error', (error) => { lastError = error.message || error.code; });
  let chain = Promise.resolve(); // keep message order
  client.on('message', (topic, payload, packet) => {
    chain = chain.then(() => handleMessage(topic, payload, packet.retain)).catch((error) => console.error('[mqtt]', error.message));
  });
}

export async function stop() {
  connected = false;
  for (const { timer, resolve } of pending.values()) {
    clearTimeout(timer);
    resolve({ acknowledged: false, reason: 'broker_disconnected' });
  }
  pending.clear();
  if (client) {
    const old = client;
    client = null;
    old.removeAllListeners();
    old.on('error', () => {});
    await old.endAsync(true);
  }
  device = { online: false, sessionId: null, lastSeen: null, ip: null, firmware: null, rssi: null, settingsVersion: null };
}

/** One-off connection attempt for the "Test MQTT" button. */
export async function testBroker(config) {
  const started = Date.now();
  try {
    const probe = await mqtt.connectAsync(brokerUrl(config), {
      username: config.username || undefined, password: config.password || undefined,
      connectTimeout: 4000, reconnectPeriod: 0,
    }, false);
    await probe.endAsync(true);
    return { ok: true, message: `Connected to ${config.host}:${config.port} in ${Date.now() - started} ms.` };
  } catch (error) {
    return { ok: false, message: `Could not connect to ${config.host}:${config.port}: ${error.message || error.code}` };
  }
}
