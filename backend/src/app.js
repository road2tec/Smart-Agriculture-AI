import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { errorHandler, requireAuth, requireDatabase, wrap } from './middleware/index.js';
import { brokerStatus } from './services/mqttService.js';
import { aiHealth } from './services/detection.js';
import auth from './routes/auth.js';
import sensors from './routes/sensors.js';
import detections from './routes/detections.js';
import irrigation from './routes/irrigation.js';
import hardware from './routes/hardware.js';
import settings from './routes/settings.js';
import analytics from './routes/analytics.js';
import alerts from './routes/alerts.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: env.frontendOrigins }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', wrap(async (req, res) => {
    const ai = await aiHealth().catch(() => ({ status: 'offline' }));
    const database = mongoose.connection.readyState === 1;
    res.status(database ? 200 : 503).json({
      service: 'agriculture-backend',
      status: database ? 'ok' : 'degraded',
      database: database ? 'connected' : 'disconnected',
      mqtt: brokerStatus().connected ? 'connected' : 'disconnected',
      ai: ai.status,
    });
  }));

  app.use('/api', requireDatabase);
  app.use('/api/auth', auth);
  app.use('/api', requireAuth);
  app.use('/api/sensors', sensors);
  app.use('/api/detections', detections);
  app.use('/api/irrigation', irrigation);
  app.use('/api/hardware', hardware);
  app.use('/api/settings', settings);
  app.use('/api/analytics', analytics);
  app.use('/api/alerts', alerts);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorHandler);
  return app;
}
