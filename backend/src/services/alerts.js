import { Alert } from '../models/index.js';
import { emit } from './bus.js';

export const RECOMMENDATIONS = {
  soil_low: 'Irrigate the crop. In automatic mode the pump starts by itself when conditions are safe.',
  soil_high: 'Stop irrigating and check drainage; waterlogged roots are prone to rot.',
  temp_high: 'Provide shade or ventilation and irrigate in the cooler hours.',
  humidity_low: 'Dry air raises water demand; check soil moisture more often.',
  humidity_high: 'Improve air flow and avoid wetting fruit and leaves; fungal diseases spread in humid air.',
  ph_low: 'The sample is acidic. Confirm with a repeat test before applying agricultural lime.',
  ph_high: 'The sample is alkaline. Confirm with a repeat test before applying sulphur or organic matter.',
  gas_high: 'Ventilate the area and look for smoke, fumes or decaying material. This reading is relative, not a gas concentration.',
  water_detected: 'Irrigation is held while water or rain is detected.',
  soil_sensor_fault: 'Check the soil moisture sensor wiring. The pump stays off until readings are valid.',
  dht_fault: 'Check the DHT22 wiring and power.',
  device_offline: 'Check ESP32 power, Wi-Fi and the MQTT broker. Automatic irrigation continues on the ESP32 itself.',
  camera_offline: 'Check ESP32-CAM power and its IP address on the Hardware page.',
  pump_runtime: 'The pump reached its maximum runtime. Check the water supply, hose and sensor placement.',
};

export async function raise(source, type, { severity = 'warning', title, message, recommendation }) {
  const existing = await Alert.findOne({ source, type, active: true }).lean();
  if (existing) return null;
  const alert = await Alert.create({
    source, type, severity, title, message,
    recommendation: recommendation ?? RECOMMENDATIONS[type],
  });
  emit('alert', alert.toObject());
  return alert;
}

export async function resolve(source, type) {
  const result = await Alert.updateMany({ source, type, active: true }, { active: false, resolvedAt: new Date() });
  if (result.modifiedCount) emit('alert:resolved', { source, type });
}

/** One-off events (pump cut-off, disease found) that are not ongoing conditions. */
export async function event(source, type, details, quietMs = 10 * 60 * 1000) {
  const recent = await Alert.findOne({ source, type, createdAt: { $gt: new Date(Date.now() - quietMs) } }).lean();
  if (recent) return null;
  const alert = await Alert.create({
    source, type, active: false, resolvedAt: new Date(),
    severity: 'warning', recommendation: RECOMMENDATIONS[type], ...details,
  });
  emit('alert', alert.toObject());
  return alert;
}

const usable = (entry) => entry?.valid === true;

/** Conditions derived from one sensor reading; `null` means "cannot tell, leave as is". */
export function conditions(reading, thresholds, irrigation) {
  const { soil, temperature, humidity, ph, gas, water } = reading;
  const soilOk = usable(soil) && soil.calibrated !== false;
  return [
    ['soil_low', soilOk ? soil.percent < thresholds.soilLow : null, 'Low soil moisture', `Soil moisture is ${soil?.percent?.toFixed(0)}%.`],
    ['soil_high', soilOk ? soil.percent > thresholds.soilHigh : null, 'Excessive soil moisture', `Soil moisture is ${soil?.percent?.toFixed(0)}%.`],
    ['soil_sensor_fault', soil ? !soil.valid : null, 'Soil sensor fault', 'The soil moisture reading is outside the plausible range.'],
    ['temp_high', usable(temperature) ? temperature.value > thresholds.tempHigh : null, 'High temperature', `Temperature is ${temperature?.value?.toFixed(1)} °C.`],
    ['humidity_low', usable(humidity) ? humidity.value < thresholds.humidityLow : null, 'Low humidity', `Humidity is ${humidity?.value?.toFixed(0)}%.`],
    ['humidity_high', usable(humidity) ? humidity.value > thresholds.humidityHigh : null, 'High humidity', `Humidity is ${humidity?.value?.toFixed(0)}%.`],
    ['dht_fault', temperature ? !temperature.valid : null, 'DHT22 sensor fault', 'No valid temperature/humidity reading.'],
    ['ph_low', usable(ph) && ph.value != null ? ph.value < thresholds.phLow : null, 'Low pH', `pH is ${ph?.value?.toFixed(2)}.`],
    ['ph_high', usable(ph) && ph.value != null ? ph.value > thresholds.phHigh : null, 'High pH', `pH is ${ph?.value?.toFixed(2)}.`],
    ['gas_high', usable(gas) && !gas.warmingUp ? gas.percent > thresholds.gasHigh : null, 'Abnormal gas level', `Relative gas level is ${gas?.percent?.toFixed(0)}%.`],
    ['water_detected', usable(water) ? water.wet === true : null, irrigation.rainSensorEnabled ? 'Rain / water detected' : 'Water detected', 'The water sensor is wet.'],
  ];
}

export async function evaluateReading(source, reading, system) {
  for (const [type, active, title, message] of conditions(reading, system.thresholds, system.irrigation)) {
    if (active === null) continue;
    if (active) {
      const severity = type.endsWith('_fault') ? 'critical' : type === 'water_detected' ? 'info' : 'warning';
      await raise(source, type, { severity, title, message });
    } else {
      await resolve(source, type);
    }
  }
}
