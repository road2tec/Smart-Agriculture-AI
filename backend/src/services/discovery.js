// Lets the boards find this laptop on any Wi-Fi, so nothing has to be re-uploaded.
// The boards broadcast a short UDP question; the sender address of the packet is all we need.
import dgram from 'node:dgram';
import { env } from '../config/env.js';
import * as camera from './camera.js';
import { getCamera, updateCamera } from './settings.js';

let socket = null;

async function rememberCamera(address) {
  const settings = await getCamera();
  if (settings.ip === address) return;
  await updateCamera({ ip: address, streamUrl: '' });
  console.log(`[discovery] ESP32-CAM found at ${address}`);
  await camera.check();
}

export function start(port = env.discoveryPort) {
  socket = dgram.createSocket('udp4');
  socket.on('message', (data, sender) => {
    if (!camera.isLocalHost(sender.address)) return;
    const question = data.toString('utf8', 0, 32);
    if (question === 'AGRI?controller') socket.send(`AGRI!broker ${env.mqttPort}`, sender.port, sender.address);
    if (question === 'AGRI?camera') rememberCamera(sender.address).catch((error) => console.error('[discovery]', error.message));
  });
  // Without discovery the rest of the website still works.
  socket.on('error', (error) => console.warn(`[discovery] not available (${error.message})`));
  return new Promise((resolve) => socket.bind(port, () => resolve(socket.address().port)));
}

export function stop() {
  socket?.close();
  socket = null;
}
