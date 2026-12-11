// Finds the laptop running the project, so the same program works with any laptop.
#pragma once
#include <WiFi.h>
#include <WiFiUdp.h>

#define DISCOVERY_PORT 47810

inline bool findLaptop(IPAddress& address, uint16_t& mqttPort) {
  WiFiUDP udp;
  if (!udp.begin(DISCOVERY_PORT)) return false;
  const IPAddress targets[] = {WiFi.broadcastIP(), IPAddress(255, 255, 255, 255)};
  for (const IPAddress& target : targets) {
    udp.beginPacket(target, DISCOVERY_PORT);
    udp.print("AGRI?controller");
    udp.endPacket();
  }
  uint32_t start = millis();
  while (millis() - start < 700) {
    if (udp.parsePacket() > 0) {
      char reply[32];
      int length = udp.read(reply, sizeof(reply) - 1);
      reply[length > 0 ? length : 0] = 0;
      unsigned port = 0;
      if (sscanf(reply, "AGRI!broker %u", &port) == 1 && port > 0 && port < 65536) {
        address = udp.remoteIP();
        mqttPort = port;
        udp.stop();
        return true;
      }
    }
    delay(10);
  }
  udp.stop();
  return false;
}
