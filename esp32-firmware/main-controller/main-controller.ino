/*
  Smart agriculture main controller - ESP32 38-pin DevKit.

  Irrigation decisions are made here, on the device, so they keep working when the
  laptop, MQTT broker or Wi-Fi are unavailable.

  Libraries (Arduino Library Manager): PubSubClient, ArduinoJson, DHT sensor library,
  Adafruit Unified Sensor, Adafruit ADS1X15. Board package: esp32 by Espressif (3.x or newer).
*/
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_timer.h>
#include <esp_task_wdt.h>
#include <time.h>

#include "config.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif
#include "irrigation_logic.h"
#include "sensors.h"
#include "discovery.h"

// ---------------- MQTT topics ----------------
const char* TOPIC_SENSORS = "agriculture/sensors";
const char* TOPIC_HW_STATUS = "agriculture/hardware/status";
const char* TOPIC_PUMP_STATUS = "agriculture/pump/status";
const char* TOPIC_PUMP_CONTROL = "agriculture/pump/control";
const char* TOPIC_PUMP_ACK = "agriculture/pump/ack";
const char* TOPIC_SETTINGS = "agriculture/settings";
const char* TOPIC_ALERTS = "agriculture/alerts";
const char* TOPIC_HEARTBEAT = "agriculture/heartbeat";

WiFiClient network;
PubSubClient mqtt(network);
Preferences store;
Sensors sensors;
IrrigationConfig config;
IrrigationState state;

char bootId[9];
char sessionId[9];
uint32_t sequence = 0;
int settingsVersion = 0;
uint32_t sensorIntervalMs = 5000;

// ---------------- Relay ----------------
volatile bool timerCutoff = false;
esp_timer_handle_t cutoffTimer;
bool relayEnergised = false;

void relayWrite(bool on) {
#if RELAY_CONFIRMED
  if (on) {
    digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? LOW : HIGH);
    pinMode(PIN_RELAY, OUTPUT);
  } else if (RELAY_OFF_BY_FLOATING) {
    pinMode(PIN_RELAY, INPUT);
  } else {
    digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? HIGH : LOW);
    pinMode(PIN_RELAY, OUTPUT);
  }
  relayEnergised = on;
#else
  (void)on;
  pinMode(PIN_RELAY, INPUT);
  relayEnergised = false;
#endif
}

// Runs from the high-resolution timer task, so the pump stops even if loop() is blocked.
void onCutoff(void*) {
  relayWrite(false);
  timerCutoff = true;
}

// ---------------- Offline run buffer ----------------
struct OfflineRun {
  bool autoMode;
  const char* startReason;
  const char* stopReason;
  uint32_t durationSec;
  uint32_t endedAtSec;
};
OfflineRun offlineRuns[10];
int offlineCount = 0;

uint32_t uptimeSec() { return (uint32_t)(esp_timer_get_time() / 1000000ULL); }

IrrigationInputs currentInputs() {
  IrrigationInputs in;
  in.relayReady = RELAY_CONFIRMED;
  in.soilValid = sensors.soilValid();
  in.soilCalibrated = sensors.cal.soilCalibrated;
  in.soilPercent = in.soilValid ? sensors.soilPercent() : 0;
  in.waterValid = sensors.waterValid();
  in.rain = in.waterValid && sensors.waterWet();
  return in;
}

bool publishJson(const char* topic, JsonDocument& doc) {
  if (!mqtt.connected()) return false;
  char buffer[1024];
  size_t length = serializeJson(doc, buffer, sizeof(buffer));
  return mqtt.publish(topic, (const uint8_t*)buffer, length, false);
}

void publishPumpStatus() {
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["on"] = state.on;
  doc["mode"] = config.autoMode ? "auto" : "manual";
  doc["reason"] = state.reason;
  doc["runtimeSec"] = state.on ? uptimeSec() - state.startedAt : 0;
  publishJson(TOPIC_PUMP_STATUS, doc);
}

// Applies a change of the state machine to the relay, timer and dashboard.
void applyPumpChange(bool wasOn, uint32_t previousStart) {
  if (state.on && !wasOn) {
    timerCutoff = false;
    esp_timer_stop(cutoffTimer);
    esp_timer_start_once(cutoffTimer, (uint64_t)config.maxRuntimeSec * 1000000ULL);
    relayWrite(true);
    Serial.printf("[pump] ON (%s)\n", state.reason);
  } else if (!state.on && wasOn) {
    relayWrite(false);
    esp_timer_stop(cutoffTimer);
    Serial.printf("[pump] OFF (%s)\n", state.reason);
    if (!mqtt.connected()) {
      if (offlineCount == 10) {
        memmove(offlineRuns, offlineRuns + 1, sizeof(OfflineRun) * 9);
        offlineCount = 9;
      }
      offlineRuns[offlineCount++] = {config.autoMode, state.startReason, state.reason, uptimeSec() - previousStart, uptimeSec()};
    }
  }
  if (state.on != wasOn) publishPumpStatus();
}

void runIrrigation() {
  bool wasOn = state.on;
  uint32_t start = state.startedAt;
  if (timerCutoff) {
    timerCutoff = false;
    if (state.on) stopPumpState(state, uptimeSec(), "max_runtime_reached");
  }
  irrigationStep(state, config, currentInputs(), uptimeSec());
  applyPumpChange(wasOn, start);
}

void forceStop(const char* reason) {
  if (!state.on) return;
  uint32_t start = state.startedAt;
  stopPumpState(state, uptimeSec(), reason);
  applyPumpChange(true, start);
}

// ---------------- Settings (from the website, persisted in flash) ----------------
bool applySettings(const char* json, size_t length) {
  JsonDocument doc;
  if (deserializeJson(doc, json, length)) return false;
  if (strcmp(doc["deviceId"] | "", DEVICE_ID) != 0) return false;

  JsonObject irrigation = doc["irrigation"];
  JsonObject c = doc["calibration"];
  if (irrigation.isNull() || c.isNull()) return false;

  float startBelow = irrigation["startBelow"] | config.startBelow;
  float stopAbove = irrigation["stopAbove"] | config.stopAbove;
  if (startBelow >= 0 && stopAbove <= 100 && startBelow < stopAbove) {
    config.startBelow = startBelow;
    config.stopAbove = stopAbove;
  }
  config.maxRuntimeSec = constrain((long)(irrigation["maxRuntimeSec"] | (long)config.maxRuntimeSec), 5L, 1800L);
  config.cooldownSec = constrain((long)(irrigation["cooldownSec"] | (long)config.cooldownSec), 10L, 7200L);
  config.rainSensorEnabled = irrigation["rainSensorEnabled"] | config.rainSensorEnabled;
  config.autoMode = strcmp(irrigation["mode"] | (config.autoMode ? "auto" : "manual"), "auto") == 0;
  sensorIntervalMs = constrain((long)(doc["sensorIntervalSec"] | 5L), 2L, 300L) * 1000UL;

  Calibration& cal = sensors.cal;
  int dry = c["soilDryRaw"] | cal.soilDryRaw;
  int wet = c["soilWetRaw"] | cal.soilWetRaw;
  if (abs(dry - wet) >= 1000) {
    cal.soilDryRaw = dry;
    cal.soilWetRaw = wet;
    cal.soilCalibrated = c["soilCalibrated"] | false;
  }
  cal.phNeutralVoltage = c["phNeutralVoltage"] | 0.0f;
  cal.phAcidVoltage = c["phAcidVoltage"] | 0.0f;
  cal.phNeutralBuffer = c["phNeutralBuffer"] | 7.0f;
  cal.phAcidBuffer = c["phAcidBuffer"] | 4.0f;
  int clean = c["gasCleanRaw"] | cal.gasCleanRaw;
  int top = c["gasMaxRaw"] | cal.gasMaxRaw;
  if (top > clean) { cal.gasCleanRaw = clean; cal.gasMaxRaw = top; }
  int dark = c["ldrDarkRaw"] | cal.ldrDarkRaw;
  int bright = c["ldrBrightRaw"] | cal.ldrBrightRaw;
  if (abs(dark - bright) >= 200) { cal.ldrDarkRaw = dark; cal.ldrBrightRaw = bright; }
  cal.waterThresholdRaw = c["waterThresholdRaw"] | cal.waterThresholdRaw;
  cal.waterWetWhenAbove = c["waterWetWhenAbove"] | cal.waterWetWhenAbove;

  settingsVersion = doc["version"] | 0;
  return true;
}

// ---------------- Commands ----------------
char seenCommands[8][40];
int seenIndex = 0;

void acknowledge(const char* commandId, bool accepted, const char* reason) {
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["commandId"] = commandId;
  doc["accepted"] = accepted;
  doc["reason"] = reason;
  doc["on"] = state.on;
  publishJson(TOPIC_PUMP_ACK, doc);
}

void handleCommand(const byte* payload, unsigned int length) {
  JsonDocument doc;
  if (deserializeJson(doc, payload, length)) return;
  const char* commandId = doc["commandId"] | "";
  const char* action = doc["action"] | "";
  if (strcmp(doc["deviceId"] | "", DEVICE_ID) != 0 || !*commandId) return;
  bool turnOn = strcmp(action, "ON") == 0;
  if (!turnOn && strcmp(action, "OFF") != 0) return;

  for (int i = 0; i < 8; i++) {
    if (strncmp(seenCommands[i], commandId, 39) == 0) {  // duplicate delivery: do not run again
      acknowledge(commandId, true, "duplicate");
      return;
    }
  }
  strlcpy(seenCommands[seenIndex], commandId, sizeof(seenCommands[0]));
  seenIndex = (seenIndex + 1) % 8;

  // An ON issued for an earlier connection is stale. OFF is always safe to obey.
  if (turnOn && strcmp(doc["sessionId"] | "", sessionId) != 0) {
    acknowledge(commandId, false, "stale_command");
    return;
  }
  bool wasOn = state.on;
  uint32_t start = state.startedAt;
  const char* result = "";
  bool accepted = irrigationCommand(state, config, currentInputs(), turnOn, uptimeSec(), result);
  applyPumpChange(wasOn, start);
  acknowledge(commandId, accepted, result);
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, TOPIC_PUMP_CONTROL) == 0) {
    handleCommand(payload, length);
  } else if (strcmp(topic, TOPIC_SETTINGS) == 0) {
    int previous = settingsVersion;
    if (applySettings((const char*)payload, length)) {
      if (previous != settingsVersion) {
        String json;
        json.concat((const char*)payload, length);
        store.putString("settings", json);
        Serial.printf("[settings] applied version %d\n", settingsVersion);
      }
      runIrrigation();
      publishPumpStatus();
    } else {
      Serial.println("[settings] rejected");
    }
  }
}

// ---------------- Connectivity (never blocks for long) ----------------
void maintainWifi() {
  static uint32_t lastAttempt = 0;
  static bool wasConnected = false;
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected && !wasConnected) {
    Serial.printf("[wifi] connected, IP %s\n", WiFi.localIP().toString().c_str());
    configTime(0, 0, "pool.ntp.org");
  }
  wasConnected = connected;
  if (!connected && millis() - lastAttempt > 10000) {
    lastAttempt = millis();
    Serial.println("[wifi] connecting...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
}

void maintainMqtt() {
  static uint32_t lastAttempt = 0;
  static bool wasConnected = false;
  if (mqtt.connected()) {
    mqtt.loop();
    return;
  }
  if (wasConnected) {
    wasConnected = false;
    Serial.println("[mqtt] connection lost");
    if (!config.autoMode) forceStop("connection_lost");  // nobody could press OFF
  }
  if (WiFi.status() != WL_CONNECTED || millis() - lastAttempt < 5000) return;
  lastAttempt = millis();

  // MQTT_HOST "auto": ask on the Wi-Fi which laptop runs the project.
  if (strcmp(MQTT_HOST, "auto") == 0) {
    IPAddress laptop;
    uint16_t port = MQTT_PORT;
    if (!findLaptop(laptop, port)) {
      Serial.println("[find] no laptop answered - is the project running on this Wi-Fi?");
      return;
    }
    Serial.printf("[find] laptop at %s\n", laptop.toString().c_str());
    mqtt.setServer(laptop, port);
  } else {
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
  }

  snprintf(sessionId, sizeof(sessionId), "%08lx", (unsigned long)esp_random());
  String clientId = String("agri-") + DEVICE_ID;
  String will = String("{\"deviceId\":\"") + DEVICE_ID + "\",\"online\":false}";
  if (!mqtt.connect(clientId.c_str(), MQTT_USERNAME, MQTT_PASSWORD, TOPIC_HW_STATUS, 1, false, will.c_str())) {
    Serial.printf("[mqtt] connect failed, state %d\n", mqtt.state());
    return;
  }
  wasConnected = true;
  Serial.println("[mqtt] connected");
  mqtt.subscribe(TOPIC_PUMP_CONTROL, 1);
  mqtt.subscribe(TOPIC_SETTINGS, 1);

  JsonDocument online;
  online["deviceId"] = DEVICE_ID;
  online["online"] = true;
  online["ip"] = WiFi.localIP().toString();
  online["firmware"] = FIRMWARE_VERSION;
  publishJson(TOPIC_HW_STATUS, online);
  sendHeartbeat();
  publishPumpStatus();

  for (int i = 0; i < offlineCount; i++) {
    JsonDocument run;
    run["deviceId"] = DEVICE_ID;
    run["event"] = "offline_run";
    run["mode"] = offlineRuns[i].autoMode ? "auto" : "manual";
    run["startReason"] = offlineRuns[i].startReason;
    run["stopReason"] = offlineRuns[i].stopReason;
    run["durationSec"] = offlineRuns[i].durationSec;
    run["secondsAgo"] = uptimeSec() - offlineRuns[i].endedAtSec;
    publishJson(TOPIC_PUMP_STATUS, run);
  }
  offlineCount = 0;
}

void sendHeartbeat() {
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["sessionId"] = sessionId;
  doc["uptimeMs"] = millis();
  doc["rssi"] = WiFi.RSSI();
  doc["ip"] = WiFi.localIP().toString();
  doc["firmware"] = FIRMWARE_VERSION;
  doc["settingsVersion"] = settingsVersion;
  publishJson(TOPIC_HEARTBEAT, doc);
}

void sendReadings() {
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["bootId"] = bootId;
  doc["seq"] = sequence++;
  doc["uptimeMs"] = millis();
  time_t now = time(nullptr);
  if (now > 1700000000) doc["epoch"] = (uint32_t)now;
  sensors.fill(doc, millis(), config.startBelow, config.stopAbove);
  serializeJson(doc, Serial);
  Serial.println();
  publishJson(TOPIC_SENSORS, doc);
}

void reportAdsFault() {
  if (!USE_ADS1115) return;
  static bool wasOk = true;
  static bool pending = false;
  if (sensors.adsOk != wasOk) {
    wasOk = sensors.adsOk;
    pending = !wasOk;
    if (!wasOk) Serial.println("[sensor] ADS1115 not responding - check SDA/SCL and power");
  }
  if (pending && mqtt.connected()) {
    JsonDocument doc;
    doc["deviceId"] = DEVICE_ID;
    doc["type"] = "ads1115_missing";
    doc["message"] = "ADS1115 is not responding. Soil, pH, gas and water readings are unavailable.";
    pending = !publishJson(TOPIC_ALERTS, doc);
  }
}

void setup() {
  relayWrite(false);  // first thing: pump off
  Serial.begin(115200);
  delay(200);
  Serial.println("\n== Smart Agriculture controller " FIRMWARE_VERSION " ==");
#if !RELAY_CONFIRMED
  Serial.println("!! Pump disabled: run relay_pump_test, then set RELAY_CONFIRMED 1 in config.h");
#endif
  snprintf(bootId, sizeof(bootId), "%08lx", (unsigned long)esp_random());
  strcpy(sessionId, "none");

  const esp_timer_create_args_t timerArgs = {.callback = &onCutoff, .arg = nullptr, .dispatch_method = ESP_TIMER_TASK, .name = "pump-cutoff", .skip_unhandled_events = false};
  esp_timer_create(&timerArgs, &cutoffTimer);

  store.begin("agri", false);
  String saved = store.getString("settings", "");
  if (saved.length() && applySettings(saved.c_str(), saved.length())) {
    Serial.printf("[settings] restored version %d from flash\n", settingsVersion);
  }
  state.autoMode = config.autoMode;

  sensors.begin();

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  network.setConnectionTimeout(3000);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(1536);
  mqtt.setSocketTimeout(3);
  mqtt.setKeepAlive(10);

  // Reboot (which leaves the pump off) if loop() ever hangs.
  const esp_task_wdt_config_t watchdog = {.timeout_ms = LOOP_WATCHDOG_SEC * 1000, .idle_core_mask = 0, .trigger_panic = true};
  esp_task_wdt_reconfigure(&watchdog);
  enableLoopWDT();
}

void loop() {
  static uint32_t lastSample = 0, lastDht = 0, lastReading = 0, lastHeartbeat = 0, lastPump = 0;
  uint32_t now = millis();

  maintainWifi();
  maintainMqtt();

  if (now - lastDht >= DHT_INTERVAL_MS) {
    lastDht = now;
    sensors.sampleDht();
  }
  if (now - lastSample >= SAMPLE_INTERVAL_MS) {
    lastSample = now;
    sensors.sample();
    reportAdsFault();
    runIrrigation();
  }
  if (timerCutoff) runIrrigation();
  if (now > 3000 && now - lastReading >= sensorIntervalMs) {
    lastReading = now;
    sendReadings();
  }
  if (mqtt.connected() && now - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeat = now;
    sendHeartbeat();
  }
  if (mqtt.connected() && now - lastPump >= PUMP_STATUS_INTERVAL_MS) {
    lastPump = now;
    publishPumpStatus();
  }
  delay(5);
}
