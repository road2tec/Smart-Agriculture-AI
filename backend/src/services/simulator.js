// Simulation mode: clearly-labelled synthetic readings and a virtual pump.
// Nothing here ever publishes to MQTT.
import crypto from 'node:crypto';
import * as rules from './irrigationRules.js';
import * as pump from './pump.js';
import { ingestReading } from './ingest.js';
import { getSystem } from './settings.js';

const DEVICE = 'simulator';
let timer = null;
let world;
let state;
let lastRead = 0;
let seq = 0;
let bootId = '';

const seconds = () => Date.now() / 1000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const noise = (amount) => (Math.random() - 0.5) * amount;

export function reset() {
  world = { soil: 38, temperature: 28, humidity: 62, rain: false, soilFault: false };
  state = rules.createState(seconds());
  bootId = crypto.randomBytes(4).toString('hex');
  seq = 0;
  lastRead = 0;
}
reset();

export const controls = () => ({ rain: world.rain, soilFault: world.soilFault, running: timer !== null });

export function setControls({ rain, soilFault, soil }) {
  if (rain !== undefined) world.rain = rain;
  if (soilFault !== undefined) world.soilFault = soilFault;
  if (soil !== undefined) world.soil = clamp(soil, 0, 100);
}

function inputs() {
  return { soilValid: !world.soilFault, soilCalibrated: true, soilPercent: world.soil, waterValid: true, rain: world.rain };
}

const status = () => ({
  deviceId: DEVICE, on: state.on, mode: state.mode, reason: state.reason,
  runtimeSec: state.on ? seconds() - state.startedAt : 0,
});

const level = (value, low, high, names) => (value < low ? names[0] : value > high ? names[2] : names[1]);

export function reading() {
  const light = clamp(55 + 30 * Math.sin(seconds() / 600) + noise(4), 0, 100);
  const ph = clamp(6.6 + noise(0.15), 0, 14);
  const soil = world.soil;
  return {
    deviceId: DEVICE,
    bootId,
    seq: seq++,
    soil: world.soilFault ? { valid: false, state: 'fault' } : { percent: +soil.toFixed(1), state: level(soil, 30, 60, ['dry', 'normal', 'wet']), valid: true, calibrated: true },
    temperature: { value: +world.temperature.toFixed(1), valid: true },
    humidity: { value: +world.humidity.toFixed(1), valid: true },
    ph: { value: +ph.toFixed(2), state: level(ph, 6.5, 7.5, ['acidic', 'neutral', 'alkaline']), valid: true, calibrated: true },
    gas: { percent: +clamp(18 + noise(6), 0, 100).toFixed(1), valid: true, warmingUp: false },
    light: { percent: +light.toFixed(1), state: level(light, 25, 75, ['low', 'normal', 'high']), valid: true },
    water: { wet: world.rain, state: world.rain ? 'wet' : 'dry', valid: true },
  };
}

export async function tick() {
  const system = await getSystem();
  world.soil = clamp(world.soil + (state.on ? 1.6 : -0.12) + (world.rain ? 0.5 : 0) + noise(0.1), 0, 100);
  world.temperature = clamp(world.temperature + noise(0.3) + (28 - world.temperature) * 0.02, 10, 45);
  world.humidity = clamp(world.humidity + noise(1) + ((world.rain ? 88 : 62) - world.humidity) * 0.03, 15, 99);
  state = rules.step(state, system.irrigation, inputs(), seconds());
  await pump.update('simulation', status());
  if (seconds() - lastRead >= system.sensorIntervalSec - 0.5) {
    lastRead = seconds();
    await ingestReading('simulation', reading());
  }
}

export async function command(action) {
  const system = await getSystem();
  const result = rules.command(state, system.irrigation, inputs(), action, seconds());
  state = result.state.mode ? result.state : { ...result.state, mode: system.irrigation.mode };
  await pump.update('simulation', status());
  return { acknowledged: true, accepted: result.accepted, reason: result.reason, on: state.on };
}

export function start() {
  if (timer) return;
  reset();
  let busy = false;
  const run = () => {
    if (busy) return;
    busy = true;
    tick().catch((error) => console.error('[simulator]', error.message)).finally(() => { busy = false; });
  };
  timer = setInterval(run, 1000);
  run();
}

export async function stop() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  if (state.on) {
    state = { ...state, on: false, reason: 'simulation_stopped', startedAt: null };
    await pump.update('simulation', status());
  }
}
