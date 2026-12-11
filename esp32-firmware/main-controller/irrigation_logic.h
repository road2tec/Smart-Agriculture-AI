// Irrigation state machine. Mirrors backend/src/services/irrigationRules.js.
// No Arduino dependencies so the rules stay easy to read and compare.
#pragma once
#include <string.h>

struct IrrigationConfig {
  bool autoMode = true;
  float startBelow = 30;
  float stopAbove = 60;
  unsigned long maxRuntimeSec = 60;
  unsigned long cooldownSec = 300;
  bool rainSensorEnabled = true;
};

struct IrrigationInputs {
  bool relayReady = false;
  bool soilValid = false;
  bool soilCalibrated = false;
  float soilPercent = 0;
  bool waterValid = false;
  bool rain = false;
};

struct IrrigationState {
  bool on = false;
  bool autoMode = true;
  bool everStopped = false;
  unsigned long startedAt = 0;  // seconds since boot
  unsigned long stoppedAt = 0;
  const char* reason = "startup";
  const char* startReason = "";
};

inline const char* blockReason(const IrrigationConfig& c, const IrrigationInputs& in) {
  if (!in.relayReady) return "relay_not_configured";
  if (!in.soilValid) return "soil_sensor_fault";
  if (c.rainSensorEnabled) {
    if (!in.waterValid) return "water_sensor_fault";
    if (in.rain) return "rain_detected";
  }
  return nullptr;
}

inline void stopPumpState(IrrigationState& s, unsigned long now, const char* reason) {
  s.on = false;
  s.everStopped = true;
  s.stoppedAt = now;
  s.reason = reason;
}

inline void startPumpState(IrrigationState& s, unsigned long now, const char* reason) {
  s.on = true;
  s.startedAt = now;
  s.reason = reason;
  s.startReason = reason;
}

inline void irrigationStep(IrrigationState& s, const IrrigationConfig& c, const IrrigationInputs& in, unsigned long now) {
  if (s.autoMode != c.autoMode) {
    if (s.on) stopPumpState(s, now, "mode_changed");
    s.autoMode = c.autoMode;
  }
  const char* blocked = blockReason(c, in);
  if (s.on) {
    if (blocked) return stopPumpState(s, now, blocked);
    if (now - s.startedAt >= c.maxRuntimeSec) return stopPumpState(s, now, "max_runtime_reached");
    if (c.autoMode) {
      if (!in.soilCalibrated) return stopPumpState(s, now, "soil_not_calibrated");
      if (in.soilPercent >= c.stopAbove) return stopPumpState(s, now, "soil_wet_enough");
    }
    return;
  }
  if (!c.autoMode) return;
  if (blocked) { s.reason = blocked; return; }
  if (!in.soilCalibrated) { s.reason = "soil_not_calibrated"; return; }
  if (now < STARTUP_DELAY_SEC) { s.reason = "startup"; return; }
  if (in.soilPercent >= c.startBelow) { s.reason = "soil_moisture_ok"; return; }
  if (s.everStopped && now - s.stoppedAt < c.cooldownSec) { s.reason = "cooldown"; return; }
  startPumpState(s, now, "soil_dry");
}

// Manual command. OFF is always accepted. Returns false when ON is refused.
inline bool irrigationCommand(IrrigationState& s, const IrrigationConfig& c, const IrrigationInputs& in,
                              bool turnOn, unsigned long now, const char*& result) {
  if (!turnOn) {
    if (s.on) stopPumpState(s, now, "user_off");
    result = "user_off";
    return true;
  }
  if (c.autoMode) { result = "not_in_manual_mode"; return false; }
  const char* blocked = blockReason(c, in);
  if (blocked) { result = blocked; return false; }
  if (s.on) { result = "already_on"; return true; }
  s.autoMode = false;
  startPumpState(s, now, "user_on");
  result = "user_on";
  return true;
}
