import http from 'node:http';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { verify } from './middleware/index.js';
import { IrrigationLog } from './models/index.js';
import * as bus from './services/bus.js';
import * as camera from './services/camera.js';
import * as discovery from './services/discovery.js';
import * as mqttService from './services/mqttService.js';
import * as simulator from './services/simulator.js';
import { getSystem } from './services/settings.js';

const server = http.createServer(createApp());
const io = new Server(server, { cors: { origin: env.frontendOrigins } });
io.use((socket, next) => {
  try {
    verify(socket.handshake.auth?.token);
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});
bus.attach(io);

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${env.port} is already in use. Run stop.bat first.` : error.message);
  process.exit(1);
});
server.listen(env.port, env.host, () => console.log(`[backend] http://${env.host}:${env.port}`));

const timers = [];

async function connectDatabase() {
  for (;;) {
    try {
      await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
      return;
    } catch (error) {
      console.error(`[db] cannot reach MongoDB (${error.message}). Retrying in 5 s.`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

async function main() {
  await connectDatabase(); // mongoose reconnects by itself after this
  console.log('[db] connected');
  mongoose.connection.on('disconnected', () => console.warn('[db] disconnected; reconnecting'));
  mongoose.connection.on('reconnected', () => console.log('[db] reconnected'));

  // Pump runs left open by a previous shutdown have an unknown end time.
  await IrrigationLog.updateMany({ open: true }, { open: false, stopReason: 'server_restarted' });

  const system = await getSystem();
  await mqttService.start();
  discovery.start();
  if (system.operatingMode === 'simulation') simulator.start();

  const safely = (job) => () => job().catch((error) => console.error('[monitor]', error.message));
  timers.push(setInterval(safely(mqttService.checkHeartbeat), 3000));
  timers.push(setInterval(safely(camera.check), 15_000));
  safely(camera.check)();
}

async function shutdown() {
  timers.forEach(clearInterval);
  discovery.stop();
  await simulator.stop().catch(() => {});
  await mqttService.stop().catch(() => {});
  io.close();
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
