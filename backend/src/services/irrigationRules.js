// Irrigation state machine. The ESP32 firmware (irrigation_logic.h) implements the same
// rules; keep the two in step. The backend uses this one only for simulation mode.

export const STARTUP_DELAY_SEC = 10;

export function createState(now = 0) {
  return { on: false, mode: null, bootAt: now, startedAt: null, stoppedAt: null, reason: 'startup' };
}

/** Why the pump must not run right now, or null when running is safe. */
export function blockReason(config, inputs) {
  if (!inputs.soilValid) return 'soil_sensor_fault';
  if (config.rainSensorEnabled) {
    if (!inputs.waterValid) return 'water_sensor_fault';
    if (inputs.rain) return 'rain_detected';
  }
  return null;
}

function stop(state, now, reason) {
  return { ...state, on: false, stoppedAt: now, startedAt: null, reason };
}

function start(state, now, reason) {
  return { ...state, on: true, startedAt: now, reason };
}

/** Advance the machine one step. `now` is in seconds. */
export function step(previous, config, inputs, now) {
  let state = previous;
  if (state.mode !== config.mode) {
    if (state.on) state = stop(state, now, 'mode_changed');
    state = { ...state, mode: config.mode };
  }
  const blocked = blockReason(config, inputs);
  if (state.on) {
    if (blocked) return stop(state, now, blocked);
    if (now - state.startedAt >= config.maxRuntimeSec) return stop(state, now, 'max_runtime_reached');
    if (config.mode === 'auto') {
      if (!inputs.soilCalibrated) return stop(state, now, 'soil_not_calibrated');
      if (inputs.soilPercent >= config.stopAbove) return stop(state, now, 'soil_wet_enough');
    }
    return state;
  }
  if (config.mode !== 'auto') return state;
  if (blocked) return { ...state, reason: blocked };
  if (!inputs.soilCalibrated) return { ...state, reason: 'soil_not_calibrated' };
  if (now - state.bootAt < STARTUP_DELAY_SEC) return { ...state, reason: 'startup' };
  if (inputs.soilPercent >= config.startBelow) return { ...state, reason: 'soil_moisture_ok' };
  if (state.stoppedAt !== null && now - state.stoppedAt < config.cooldownSec) return { ...state, reason: 'cooldown' };
  return start(state, now, 'soil_dry');
}

/** Apply a manual command. Returns { state, accepted, reason }. OFF is always accepted. */
export function command(previous, config, inputs, action, now) {
  if (action === 'OFF') {
    const state = previous.on ? stop(previous, now, 'user_off') : previous;
    return { state, accepted: true, reason: 'user_off' };
  }
  if (config.mode !== 'manual') return { state: previous, accepted: false, reason: 'not_in_manual_mode' };
  const blocked = blockReason(config, inputs);
  if (blocked) return { state: previous, accepted: false, reason: blocked };
  if (previous.on) return { state: previous, accepted: true, reason: 'already_on' };
  return { state: start({ ...previous, mode: 'manual' }, now, 'user_on'), accepted: true, reason: 'user_on' };
}
