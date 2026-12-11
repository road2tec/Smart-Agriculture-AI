// Copy to secrets.h and fill in. setup.bat creates secrets.h with the MQTT values already set.
#pragma once

#define WIFI_SSID "YOUR_WIFI_NAME"       // 2.4 GHz network; the ESP32 cannot join 5 GHz
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
#define MQTT_HOST "auto"                 // "auto" finds the laptop; or type its IPv4 address
#define MQTT_PORT 1883
#define MQTT_USERNAME "agriculture"
#define MQTT_PASSWORD "agri-classroom-2026"
#define DEVICE_ID "esp32-main"           // must match the Hardware page
