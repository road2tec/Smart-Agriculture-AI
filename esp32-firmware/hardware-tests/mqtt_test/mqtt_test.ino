/*
  Wi-Fi + MQTT connectivity test (115200 baud).
  Publishes to agriculture/test every 3 s and prints what it receives back.
*/
#include <WiFi.h>
#include <PubSubClient.h>
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

WiFiClient network;
PubSubClient mqtt(network);

void onMessage(char* topic, byte* payload, unsigned int length) {
  Serial.printf("received on %s: %.*s\n", topic, (int)length, (const char*)payload);
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
}

void loop() {
  static uint32_t last = 0;
  mqtt.loop();
  if (millis() - last < 3000) return;
  last = millis();
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Wi-Fi not connected yet");
    return;
  }
  if (!mqtt.connected()) {
    Serial.printf("My IP %s. Connecting to %s:%d ... ", WiFi.localIP().toString().c_str(), MQTT_HOST, MQTT_PORT);
    if (!mqtt.connect("agri-mqtt-test", MQTT_USERNAME, MQTT_PASSWORD)) {
      Serial.printf("failed, state %d (-2: unreachable/firewall, 4 or 5: bad password)\n", mqtt.state());
      return;
    }
    Serial.println("connected");
    mqtt.subscribe("agriculture/test");
  }
  String message = String("hello ") + millis();
  mqtt.publish("agriculture/test", message.c_str());
}
