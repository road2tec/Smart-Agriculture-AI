// Sensor sampling, median filtering, calibration and validity checks.
#pragma once
#include <Wire.h>
#include <Adafruit_ADS1X15.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include "config.h"

struct Calibration {
  int soilDryRaw = 22000;
  int soilWetRaw = 9000;
  bool soilCalibrated = false;
  float phNeutralVoltage = 0;  // 0 = not calibrated
  float phAcidVoltage = 0;
  float phNeutralBuffer = 7.0f;
  float phAcidBuffer = 4.0f;
  int gasCleanRaw = 4000;
  int gasMaxRaw = 24000;
  int ldrDarkRaw = 4095;
  int ldrBrightRaw = 0;
  int waterThresholdRaw = 18000;  // rain board: output is high when dry, low when wet
  bool waterWetWhenAbove = false;
};

// Median of the last few samples: removes relay/pump noise spikes.
class MedianFilter {
 public:
  void add(int value) {
    samples[index] = value;
    index = (index + 1) % SIZE;
    if (count < SIZE) count++;
  }
  void clear() { count = 0; index = 0; }
  bool ready() const { return count >= 3; }
  int value() const {
    int sorted[SIZE];
    for (int i = 0; i < count; i++) {
      int v = samples[i], j = i - 1;
      while (j >= 0 && sorted[j] > v) { sorted[j + 1] = sorted[j]; j--; }
      sorted[j + 1] = v;
    }
    return count ? sorted[count / 2] : 0;
  }

 private:
  static const int SIZE = 9;
  int samples[SIZE] = {0};
  int index = 0;
  int count = 0;
};

inline float clampPercent(float v) { return v < 0 ? 0 : (v > 100 ? 100 : v); }

class Sensors {
 public:
  Calibration cal;
  bool adsOk = false;

  void begin() {
    Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
    Wire.setTimeOut(50);
    analogReadResolution(12);
    analogSetPinAttenuation(PIN_LDR, ADC_11db);
    dht.begin();
#if USE_ADS1115
    initAds();
#else
    analogSetPinAttenuation(PIN_SOIL, ADC_11db);
    analogSetPinAttenuation(PIN_WATER, ADC_11db);
    analogSetPinAttenuation(PIN_PH, ADC_11db);
    analogSetPinAttenuation(PIN_GAS, ADC_11db);
#endif
  }

  void sample() {
    light.add(analogRead(PIN_LDR));
#if !USE_ADS1115
    soil.add(readDirect(PIN_SOIL));
    water.add(readDirect(PIN_WATER));
    ph.add(readDirect(PIN_PH));
    gas.add(readDirect(PIN_GAS));
    return;
#endif
    Wire.beginTransmission(ADS_ADDRESS);
    bool present = Wire.endTransmission() == 0;
    if (!present) {
      adsOk = false;
      soil.clear(); ph.clear(); gas.clear(); water.clear();
      return;
    }
    if (!adsOk && !initAds()) return;
    soil.add(ads.readADC_SingleEnded(ADS_CH_SOIL));
    ph.add(ads.readADC_SingleEnded(ADS_CH_PH));
    gas.add(ads.readADC_SingleEnded(ADS_CH_GAS));
    water.add(ads.readADC_SingleEnded(ADS_CH_WATER));
  }

  void sampleDht() {
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    bool ok = !isnan(t) && !isnan(h) && t >= -40 && t <= 80 && h >= 0 && h <= 100;
    if (ok) {
      temperature = t;
      humidity = h;
      dhtFailures = 0;
      dhtSeen = true;
    } else if (dhtFailures < 100) {
      dhtFailures++;
    }
  }

  bool dhtValid() const { return dhtSeen && dhtFailures < 3; }

  bool soilValid() const {
    if (!analogOk() || !soil.ready()) return false;
    int raw = soil.value();
    if (raw < 200 || raw > 26500) return false;
    if (!cal.soilCalibrated) return true;
    int low = min(cal.soilDryRaw, cal.soilWetRaw);
    int high = max(cal.soilDryRaw, cal.soilWetRaw);
    int margin = (high - low) / 4;  // far outside the calibrated span means a broken or loose probe
    return raw >= low - margin && raw <= high + margin;
  }

  float soilPercent() const {
    return clampPercent(100.0f * (cal.soilDryRaw - soil.value()) / (float)(cal.soilDryRaw - cal.soilWetRaw));
  }

  bool waterValid() const { return analogOk() && water.ready() && water.value() > -200 && water.value() < 26900; }

  bool waterWet() const {
    return cal.waterWetWhenAbove ? water.value() > cal.waterThresholdRaw : water.value() < cal.waterThresholdRaw;
  }

  // Thresholds below are only used for the state labels; alerts are configured on the website.
  void fill(JsonDocument& doc, unsigned long uptimeMs, float startBelow, float stopAbove) {
    JsonObject s = doc["soil"].to<JsonObject>();
    s["valid"] = soilValid();
    s["calibrated"] = cal.soilCalibrated;
    if (soil.ready()) s["raw"] = soil.value();
    if (soilValid()) {
      float p = soilPercent();
      s["percent"] = round1(p);
      s["state"] = p < startBelow ? "dry" : (p > stopAbove ? "wet" : "normal");
    } else {
      s["state"] = "fault";
    }

    JsonObject t = doc["temperature"].to<JsonObject>();
    JsonObject h = doc["humidity"].to<JsonObject>();
    t["valid"] = dhtValid();
    h["valid"] = dhtValid();
    if (dhtValid()) {
      t["value"] = round1(temperature);
      h["value"] = round1(humidity);
    }

    JsonObject p = doc["ph"].to<JsonObject>();
    bool calibrated = cal.phNeutralVoltage > 0 && cal.phAcidVoltage > 0 &&
                      fabsf(cal.phNeutralVoltage - cal.phAcidVoltage) >= 0.05f;
    p["calibrated"] = calibrated;
    p["valid"] = false;
    p["state"] = "uncalibrated";
    if (analogOk() && ph.ready()) {
      float volts = ph.value() * ADS_VOLTS_PER_BIT;
      p["raw"] = ph.value();
      p["voltage"] = round3(volts);
      if (calibrated) {
        float slope = (cal.phNeutralBuffer - cal.phAcidBuffer) / (cal.phNeutralVoltage - cal.phAcidVoltage);
        float value = cal.phNeutralBuffer + (volts - cal.phNeutralVoltage) * slope;
        if (volts > 0.05f && volts < 3.25f && value >= 0 && value <= 14) {
          p["valid"] = true;
          p["value"] = roundf(value * 100) / 100.0;
          p["state"] = value < 6.5f ? "acidic" : (value > 7.5f ? "alkaline" : "neutral");
        } else {
          p["state"] = "out_of_range";
        }
      }
    }

    JsonObject g = doc["gas"].to<JsonObject>();
    bool gasOk = analogOk() && gas.ready() && gas.value() > 50 && gas.value() < 26500;
    g["valid"] = gasOk;
    g["warmingUp"] = uptimeMs < GAS_WARMUP_MS;
    if (gas.ready()) {
      g["raw"] = gas.value();
      g["voltage"] = round3(gas.value() * ADS_VOLTS_PER_BIT);
    }
    if (gasOk) g["percent"] = round1(clampPercent(100.0f * (gas.value() - cal.gasCleanRaw) / (float)(cal.gasMaxRaw - cal.gasCleanRaw)));

    JsonObject l = doc["light"].to<JsonObject>();
    l["valid"] = light.ready();
    if (light.ready()) {
      float percent = clampPercent(100.0f * (light.value() - cal.ldrDarkRaw) / (float)(cal.ldrBrightRaw - cal.ldrDarkRaw));
      l["raw"] = light.value();
      l["percent"] = round1(percent);
      l["state"] = percent < 25 ? "low" : (percent > 75 ? "high" : "normal");
    }

    JsonObject w = doc["water"].to<JsonObject>();
    w["valid"] = waterValid();
    if (water.ready()) w["raw"] = water.value();
    if (waterValid()) {
      w["wet"] = waterWet();
      w["state"] = waterWet() ? "wet" : "dry";
    }
  }

 private:
  Adafruit_ADS1115 ads;
  DHT dht{PIN_DHT, DHT22};
  MedianFilter soil, ph, gas, water, light;
  float temperature = 0, humidity = 0;
  int dhtFailures = 0;
  bool dhtSeen = false;

  static double round1(float v) { return roundf(v * 10) / 10.0; }
  static double round3(float v) { return roundf(v * 1000) / 1000.0; }

  bool analogOk() const { return !USE_ADS1115 || adsOk; }

  // Same scale as the ADS1115 (0.125 mV per step), so calibration values stay valid for both.
  static int readDirect(int pin) { return analogReadMilliVolts(pin) * 8; }

  bool initAds() {
    adsOk = ads.begin(ADS_ADDRESS, &Wire);
    if (adsOk) ads.setGain(GAIN_ONE);
    return adsOk;
  }
};
