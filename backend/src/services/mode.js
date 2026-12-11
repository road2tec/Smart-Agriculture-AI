// Switching between simulation and real-hardware mode.
import * as mqttService from './mqttService.js';
import * as simulator from './simulator.js';
import { updateSystem, getSystem } from './settings.js';
import { emit } from './bus.js';

export async function switchMode(operatingMode) {
  const current = await getSystem();
  if (current.operatingMode === operatingMode) return;
  if (operatingMode === 'simulation') {
    // Never leave a manually started pump running while the dashboard looks elsewhere.
    if (mqttService.deviceStatus().online && current.irrigation.mode === 'manual') await mqttService.sendPumpCommand('OFF');
    await updateSystem({ operatingMode });
    simulator.start();
  } else {
    await simulator.stop();
    await updateSystem({ operatingMode });
    await mqttService.publishSettings();
  }
  emit('mode', { operatingMode });
}
