import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../../..');
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const number = (value, fallback) => (Number.isFinite(Number(value)) && value !== '' ? Number(value) : fallback);

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  jwtSecret = crypto.randomBytes(48).toString('hex');
  console.warn('[config] JWT_SECRET missing in .env; using a temporary one (logins reset on restart). Run setup.bat.');
}

export const env = {
  host: process.env.BACKEND_HOST || '127.0.0.1',
  port: number(process.env.BACKEND_PORT, 5050),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/smart_agriculture',
  jwtSecret,
  aiUrl: process.env.AI_SERVICE_URL || 'http://127.0.0.1:8765',
  mqttHost: process.env.MQTT_HOST || '127.0.0.1',
  mqttPort: number(process.env.MQTT_PORT, 1883),
  mqttUsername: process.env.MQTT_USERNAME || '',
  mqttPassword: process.env.MQTT_PASSWORD || '',
  discoveryPort: number(process.env.DISCOVERY_PORT, 47810),
  frontendOrigins: (process.env.FRONTEND_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(','),
  uploadDir: path.resolve(ROOT, process.env.UPLOAD_DIR || 'uploads'),
};
