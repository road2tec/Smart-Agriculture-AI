import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const source = { type: String, enum: ['real', 'simulation'], required: true };

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
  passwordHash: { type: String, required: true },
}, { timestamps: true, collection: 'users' });

const measurement = {
  raw: Number, voltage: Number, value: Number, percent: Number, state: String,
  valid: Boolean, calibrated: Boolean, wet: Boolean, warmingUp: Boolean,
};

const sensorReadingSchema = new Schema({
  source,
  deviceId: { type: String, required: true },
  bootId: String,
  seq: Number,
  uptimeMs: Number,
  deviceTime: Date,
  timestamp: { type: Date, required: true, default: Date.now },
  soil: measurement,
  temperature: measurement,
  humidity: measurement,
  ph: measurement,
  gas: measurement,
  light: measurement,
  water: measurement,
}, { collection: 'sensor_readings', versionKey: false });
sensorReadingSchema.index({ source: 1, timestamp: -1 });
sensorReadingSchema.index(
  { deviceId: 1, bootId: 1, seq: 1 },
  { unique: true, partialFilterExpression: { bootId: { $type: 'string' }, seq: { $type: 'number' } } },
);

const detectionSchema = new Schema({
  source,
  inputSource: { type: String, enum: ['esp32cam', 'webcam', 'upload'], required: true },
  imageFile: { type: String, required: true },
  requestedFruit: { type: String, enum: ['auto', 'apple', 'banana'], default: 'auto' },
  fruit: { type: String, enum: ['apple', 'banana'], required: true },
  fruitConfidence: { type: Number, min: 0, max: 1 },
  healthy: { type: Boolean, required: true },
  category: { type: String, enum: ['healthy', 'unhealthy'], required: true },
  diseaseKey: { type: String, required: true },
  diseaseName: { type: String, required: true },
  confidence: { type: Number, min: 0, max: 1, required: true },
  detections: [{ _id: false, key: String, label: String, category: String, confidence: Number, bbox: [Number] }],
  fruitBox: [Number], // where the fruit was found in the picture
  imageWidth: Number,
  imageHeight: Number,
  modelName: { type: String, required: true },
  modelVersion: { type: String, required: true },
  inferenceMs: Number,
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, collection: 'disease_detections' });
detectionSchema.index({ source: 1, createdAt: -1 });
detectionSchema.index({ source: 1, fruit: 1, diseaseKey: 1, createdAt: -1 });

const irrigationSchema = new Schema({
  source,
  deviceId: String,
  mode: { type: String, enum: ['auto', 'manual'], required: true },
  startReason: String,
  stopReason: String,
  startedAt: { type: Date, required: true },
  endedAt: Date,
  durationSec: Number,
  open: { type: Boolean, default: true },
  recordedOffline: { type: Boolean, default: false },
}, { collection: 'irrigation_logs', versionKey: false });
irrigationSchema.index({ source: 1, startedAt: -1 });
irrigationSchema.index({ source: 1, open: 1 });

const deviceSchema = new Schema({
  deviceId: { type: String, required: true, unique: true },
  type: { type: String, enum: ['controller', 'camera'], required: true },
  online: { type: Boolean, default: false },
  lastSeen: Date,
  ip: String,
  firmware: String,
  rssi: Number,
  history: [{ _id: false, online: Boolean, at: Date }],
}, { collection: 'hardware_devices', versionKey: false });

const alertSchema = new Schema({
  source,
  type: { type: String, required: true },
  severity: { type: String, enum: ['info', 'warning', 'critical'], required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  recommendation: String,
  active: { type: Boolean, default: true },
  acknowledged: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  resolvedAt: Date,
}, { collection: 'alerts', versionKey: false });
alertSchema.index({ source: 1, createdAt: -1 });
alertSchema.index({ source: 1, type: 1, active: 1 });

const percent = (fallback) => ({ type: Number, min: 0, max: 100, default: fallback });

const systemSettingsSchema = new Schema({
  key: { type: String, default: 'default', unique: true },
  version: { type: Number, default: 1 },
  operatingMode: { type: String, enum: ['simulation', 'real'], default: 'simulation' },
  deviceId: { type: String, default: 'esp32-main', match: /^[A-Za-z0-9_-]{1,32}$/ },
  mqtt: {
    host: { type: String, required: true },
    port: { type: Number, min: 1, max: 65535, required: true },
    username: { type: String, default: '' },
    password: { type: String, default: '' },
  },
  sensorIntervalSec: { type: Number, min: 2, max: 300, default: 5 },
  irrigation: {
    mode: { type: String, enum: ['auto', 'manual'], default: 'auto' },
    startBelow: percent(30),
    stopAbove: percent(60),
    maxRuntimeSec: { type: Number, min: 5, max: 1800, default: 60 },
    cooldownSec: { type: Number, min: 10, max: 7200, default: 300 },
    rainSensorEnabled: { type: Boolean, default: true },
  },
  thresholds: {
    soilLow: percent(30),
    soilHigh: percent(80),
    tempHigh: { type: Number, min: -20, max: 80, default: 35 },
    humidityLow: percent(30),
    humidityHigh: percent(85),
    phLow: { type: Number, min: 0, max: 14, default: 5.5 },
    phHigh: { type: Number, min: 0, max: 14, default: 7.5 },
    gasHigh: percent(60),
    lightLow: percent(25),
    lightHigh: percent(75),
  },
}, { timestamps: true, collection: 'system_settings' });

const cameraSettingsSchema = new Schema({
  key: { type: String, default: 'default', unique: true },
  ip: { type: String, default: '' },
  streamUrl: { type: String, default: '' },
  resolution: { type: String, enum: ['QVGA', 'VGA', 'SVGA', 'XGA', 'UXGA'], default: 'VGA' },
}, { timestamps: true, collection: 'camera_settings' });

const calibrationSchema = new Schema({
  key: { type: String, default: 'default', unique: true },
  soilDryRaw: { type: Number, default: 22000 },
  soilWetRaw: { type: Number, default: 9000 },
  soilCalibrated: { type: Boolean, default: false },
  phNeutralVoltage: { type: Number, default: null },
  phAcidVoltage: { type: Number, default: null },
  phNeutralBuffer: { type: Number, default: 7.0 },
  phAcidBuffer: { type: Number, default: 4.0 },
  gasCleanRaw: { type: Number, default: 4000 },
  gasMaxRaw: { type: Number, default: 24000 },
  ldrDarkRaw: { type: Number, default: 4095 },
  ldrBrightRaw: { type: Number, default: 0 },
  waterThresholdRaw: { type: Number, default: 18000 },
  waterWetWhenAbove: { type: Boolean, default: false },
}, { timestamps: true, collection: 'calibration_settings' });

export const User = model('User', userSchema);
export const SensorReading = model('SensorReading', sensorReadingSchema);
export const Detection = model('Detection', detectionSchema);
export const IrrigationLog = model('IrrigationLog', irrigationSchema);
export const HardwareDevice = model('HardwareDevice', deviceSchema);
export const Alert = model('Alert', alertSchema);
export const SystemSettings = model('SystemSettings', systemSettingsSchema);
export const CameraSettings = model('CameraSettings', cameraSettingsSchema);
export const CalibrationSettings = model('CalibrationSettings', calibrationSchema);
export const ALL_MODELS = [User, SensorReading, Detection, IrrigationLog, HardwareDevice, Alert, SystemSettings, CameraSettings, CalibrationSettings];
