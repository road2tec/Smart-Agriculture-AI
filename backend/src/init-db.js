// Create all collections, indexes and default settings documents.
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { ALL_MODELS } from './models/index.js';
import { getCalibration, getCamera, getSystem } from './services/settings.js';

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
  for (const model of ALL_MODELS) {
    await model.createCollection();
    await model.syncIndexes();
  }
  await Promise.all([getSystem(), getCamera(), getCalibration()]);
  console.log(`Database "${mongoose.connection.name}" ready: ${ALL_MODELS.map((m) => m.collection.name).join(', ')}`);
  await mongoose.disconnect();
} catch (error) {
  console.error(`Could not initialise MongoDB at ${env.mongoUri.replace(/\/\/[^@]*@/, '//***@')}: ${error.message}`);
  process.exit(1);
}
