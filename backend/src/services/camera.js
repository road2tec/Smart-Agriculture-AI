// ESP32-CAM access. Only private-network addresses are contacted.
import net from 'node:net';
import { HardwareDevice } from '../models/index.js';
import { emit } from './bus.js';
import * as alerts from './alerts.js';
import { getCamera, getSystem } from './settings.js';

const MAX_IMAGE = 5 * 1024 * 1024;
let status = { configured: false, online: false, checkedAt: null, info: null, error: null };

export function isLocalHost(host) {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (name === 'localhost' || /^[a-z0-9-]+\.local$/.test(name)) return true;
  if (net.isIPv4(name)) {
    const [a, b] = name.split('.').map(Number);
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }
  return name === '::1';
}

/** Accepts "192.168.1.50" or "192.168.1.50:8080". */
export function parseAddress(value) {
  const url = new URL(`http://${value}`);
  if (url.host !== value.toLowerCase() || !isLocalHost(url.hostname)) {
    throw new Error('The camera address must be an IP address on your local network.');
  }
  return url;
}

export function validateStreamUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !isLocalHost(url.hostname) || url.username || url.password) {
    throw new Error('The stream URL must be http:// on your local network.');
  }
  return url.toString();
}

export function urls(settings) {
  if (!settings.ip) return null;
  const base = parseAddress(settings.ip);
  return {
    capture: new URL('/capture', base).toString(),
    status: new URL('/status', base).toString(),
    config: new URL('/config', base).toString(),
    stream: settings.streamUrl || `http://${base.hostname}:81/stream`,
  };
}

async function request(url, timeout) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
  if (!response.ok) throw new Error(`Camera replied with HTTP ${response.status}`);
  return response;
}

const reason = (error) => (error.name === 'TimeoutError' ? 'timed out' : error.cause?.code || error.message);

export const getStatus = () => ({ ...status });

export async function check() {
  const settings = await getCamera();
  const target = urls(settings);
  const previous = status.online;
  if (!target) {
    status = { configured: false, online: false, checkedAt: new Date(), info: null, error: 'No camera IP configured.' };
  } else {
    try {
      const info = await (await request(target.status, 4000)).json();
      status = { configured: true, online: true, checkedAt: new Date(), info, error: null };
    } catch (error) {
      status = { configured: true, online: false, checkedAt: new Date(), info: null, error: reason(error) };
    }
  }
  if (previous !== status.online) {
    await HardwareDevice.updateOne(
      { deviceId: 'esp32-cam' },
      { $set: { type: 'camera', online: status.online, ip: settings.ip, ...(status.online && { lastSeen: new Date() }) }, $push: { history: { $each: [{ online: status.online, at: new Date() }], $slice: -200 } } },
      { upsert: true },
    );
  }
  emit('camera', getStatus());
  const { operatingMode } = await getSystem();
  if (operatingMode === 'real' && status.configured) {
    if (status.online) await alerts.resolve('real', 'camera_offline');
    else await alerts.raise('real', 'camera_offline', { title: 'Camera disconnected', message: `ESP32-CAM did not respond (${status.error}).` });
  }
  return getStatus();
}

export async function capture() {
  const target = urls(await getCamera());
  if (!target) throw Object.assign(new Error('Set the ESP32-CAM IP address on the Hardware page first.'), { status: 409 });
  let buffer;
  try {
    const response = await request(target.capture, 12_000);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_IMAGE) throw new Error('image too large');
      chunks.push(chunk);
    }
    buffer = Buffer.concat(chunks);
  } catch (error) {
    throw Object.assign(new Error(`Could not capture from ESP32-CAM: ${reason(error)}`), { status: 502 });
  }
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) throw Object.assign(new Error('The camera did not return a JPEG image.'), { status: 502 });
  return buffer;
}

export async function applyResolution(resolution) {
  const target = urls(await getCamera());
  if (!target) return { applied: false, message: 'Saved. No camera IP configured yet.' };
  try {
    await request(`${target.config}?res=${encodeURIComponent(resolution)}`, 4000);
    return { applied: true, message: `Camera resolution set to ${resolution}.` };
  } catch (error) {
    return { applied: false, message: `Saved, but the camera could not be reached (${reason(error)}).` };
  }
}
