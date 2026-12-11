import test from 'node:test';
import assert from 'node:assert/strict';
import { command, createState, step } from '../src/services/irrigationRules.js';

const config = { mode: 'auto', startBelow: 30, stopAbove: 60, maxRuntimeSec: 60, cooldownSec: 300, rainSensorEnabled: true };
const dry = { soilValid: true, soilCalibrated: true, soilPercent: 20, waterValid: true, rain: false };
const run = (state, inputs, now, cfg = config) => step(state, cfg, inputs, now);

test('pump is off at startup and waits for the startup delay', () => {
  const first = run(createState(0), dry, 1);
  assert.equal(first.on, false);
  assert.equal(first.reason, 'startup');
  assert.equal(run(first, dry, 11).on, true);
});

test('starts on dry soil, stops at the upper threshold (hysteresis)', () => {
  let state = run(createState(0), dry, 20);
  assert.equal(state.on, true);
  state = run(state, { ...dry, soilPercent: 45 }, 30);
  assert.equal(state.on, true, 'keeps running between the thresholds');
  state = run(state, { ...dry, soilPercent: 61 }, 40);
  assert.equal(state.on, false);
  assert.equal(state.reason, 'soil_wet_enough');
});

test('rain and sensor faults stop the pump and block a restart', () => {
  for (const [inputs, reason] of [
    [{ ...dry, rain: true }, 'rain_detected'],
    [{ ...dry, soilValid: false }, 'soil_sensor_fault'],
    [{ ...dry, waterValid: false }, 'water_sensor_fault'],
  ]) {
    const running = run(createState(0), dry, 20);
    const stopped = run(running, inputs, 25);
    assert.equal(stopped.on, false);
    assert.equal(stopped.reason, reason);
    assert.equal(run(createState(0), inputs, 100).on, false);
  }
});

test('water sensor is ignored when rain detection is disabled', () => {
  const state = run(createState(0), { ...dry, rain: true }, 20, { ...config, rainSensorEnabled: false });
  assert.equal(state.on, true);
});

test('maximum runtime stops the pump and the cooldown delays a restart', () => {
  let state = run(createState(0), dry, 20);
  state = run(state, dry, 80);
  assert.equal(state.on, false);
  assert.equal(state.reason, 'max_runtime_reached');
  assert.equal(run(state, dry, 200).reason, 'cooldown');
  assert.equal(run(state, dry, 381).on, true);
});

test('an uncalibrated soil sensor never starts automatic irrigation', () => {
  const state = run(createState(0), { ...dry, soilCalibrated: false }, 100);
  assert.equal(state.on, false);
  assert.equal(state.reason, 'soil_not_calibrated');
});

test('manual commands obey safety limits', () => {
  const manual = { ...config, mode: 'manual' };
  const idle = run(createState(0), dry, 20, manual);
  assert.equal(idle.on, false, 'manual mode never starts by itself');
  assert.equal(command(idle, config, dry, 'ON', 20).accepted, false, 'ON is refused in auto mode');
  assert.equal(command(idle, manual, { ...dry, rain: true }, 'ON', 20).reason, 'rain_detected');
  assert.equal(command(idle, manual, { ...dry, soilValid: false }, 'ON', 20).accepted, false);
  const on = command(idle, manual, dry, 'ON', 20);
  assert.equal(on.state.on, true);
  assert.equal(run(on.state, dry, 80, manual).reason, 'max_runtime_reached');
  assert.equal(command(on.state, manual, dry, 'OFF', 30).state.on, false);
});

test('changing the mode switches the pump off', () => {
  const running = run(createState(0), dry, 20);
  const switched = run(running, dry, 25, { ...config, mode: 'manual' });
  assert.equal(switched.on, false);
  assert.equal(switched.reason, 'mode_changed');
});
