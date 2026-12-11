// Latest confirmed pump state per source, plus the irrigation log.
import { IrrigationLog } from '../models/index.js';
import { emit } from './bus.js';
import * as alerts from './alerts.js';

const blank = () => ({ known: false, on: false, mode: null, reason: null, startedAt: null, updatedAt: null, lastIrrigation: null });
const states = { real: blank(), simulation: blank() };
let queue = Promise.resolve();

export function getState(source) {
  const state = states[source];
  const runtimeSec = state.on && state.startedAt ? Math.max(0, Math.round((Date.now() - state.startedAt) / 1000)) : 0;
  return { ...state, source, runtimeSec };
}

/** Serialised so two quick status messages cannot open two logs. */
export function update(source, status) {
  const task = queue.then(() => apply(source, status));
  queue = task.catch((error) => console.error('[pump]', error.message));
  return task;
}

async function apply(source, { on, mode, reason, runtimeSec = 0, deviceId }) {
  const state = states[source];
  const now = Date.now();
  const startedAt = on ? (state.on ? state.startedAt : new Date(now - runtimeSec * 1000)) : null;
  const open = await IrrigationLog.findOne({ source, open: true }).sort({ startedAt: -1 });
  if (on && !open) {
    await IrrigationLog.create({ source, deviceId, mode, startReason: reason, startedAt });
  } else if (!on && open) {
    open.open = false;
    open.endedAt = new Date(now);
    open.stopReason = reason;
    open.durationSec = Math.round((now - open.startedAt) / 1000);
    await open.save();
    if (reason === 'max_runtime_reached') {
      await alerts.event(source, 'pump_runtime', { title: 'Pump runtime limit reached', message: `The pump was stopped after ${open.durationSec} s.` }, 60_000);
    }
  }
  const last = await IrrigationLog.findOne({ source }).sort({ startedAt: -1 }).lean();
  const changed = state.on !== on || state.mode !== mode || state.reason !== reason || !state.known;
  Object.assign(state, { known: true, on, mode, reason, startedAt, updatedAt: new Date(now), lastIrrigation: last?.startedAt ?? null });
  if (changed) emit('pump', getState(source));
}

/** The link to the device was lost: the true pump state is unknown from here on. */
export async function markUnknown(source) {
  await queue;
  const open = await IrrigationLog.findOne({ source, open: true });
  if (open) {
    open.open = false;
    open.stopReason = 'connection_lost';
    open.endedAt = new Date();
    await open.save(); // duration is left empty: it was not observed
  }
  const lastIrrigation = states[source].lastIrrigation;
  states[source] = { ...blank(), lastIrrigation };
  emit('pump', getState(source));
}

/** A run the ESP32 completed while it could not reach the broker. */
export async function recordOfflineRun(source, { deviceId, mode, startReason, stopReason, durationSec, secondsAgo }) {
  const endedAt = new Date(Date.now() - secondsAgo * 1000);
  await IrrigationLog.create({
    source, deviceId, mode, startReason, stopReason, durationSec,
    startedAt: new Date(endedAt - durationSec * 1000), endedAt, open: false, recordedOffline: true,
  });
}

export function reset() {
  states.real = blank();
  states.simulation = blank();
}
