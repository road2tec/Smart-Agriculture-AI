/*
  Individual sensor test (115200 baud). The pump relay is never touched.
  Shows an I2C scan, raw ADS1115 values with voltages, the LDR and the DHT22.
  Use the raw numbers to check wiring and to calibrate.
*/
#include <Wire.h>
#include <Adafruit_ADS1X15.h>
#include <DHT.h>
#include "pins.h"

Adafruit_ADS1115 ads;
DHT dht(PIN_DHT, DHT22);
bool adsOk = false;

void setup() {
  pinMode(PIN_RELAY, INPUT);  // keep the relay released
  Serial.begin(115200);
  delay(500);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Serial.println("\nI2C scan:");
  for (uint8_t address = 8; address < 120; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) Serial.printf("  device at 0x%02X\n", address);
  }
  adsOk = ads.begin(ADS_ADDRESS, &Wire);
  if (adsOk) ads.setGain(GAIN_ONE);
  Serial.println(adsOk ? "ADS1115 found" : "ADS1115 NOT found - check wiring");
  dht.begin();
}

void printChannel(const char* name, int channel) {
  int16_t raw = ads.readADC_SingleEnded(channel);
  float volts = ads.computeVolts(raw);
  Serial.printf("  %-6s A%d  raw=%6d  %.3f V%s\n", name, channel, raw, volts,
                volts > 3.3f ? "  !! ABOVE 3.3 V - disconnect and add a divider" : "");
}

void loop() {
  Serial.println("---");
  if (adsOk) {
    printChannel("soil", ADS_CH_SOIL);
    printChannel("pH", ADS_CH_PH);
    printChannel("gas", ADS_CH_GAS);
    printChannel("water", ADS_CH_WATER);
  } else {
    Serial.printf("  soil  GPIO%d  %4u mV\n", PIN_SOIL, (unsigned)analogReadMilliVolts(PIN_SOIL));
    Serial.printf("  water GPIO%d  %4u mV\n", PIN_WATER, (unsigned)analogReadMilliVolts(PIN_WATER));
    Serial.printf("  pH    GPIO%d  %4u mV\n", PIN_PH, (unsigned)analogReadMilliVolts(PIN_PH));
    Serial.printf("  gas   GPIO%d  %4u mV\n", PIN_GAS, (unsigned)analogReadMilliVolts(PIN_GAS));
  }
  Serial.printf("  LDR   GPIO%d raw=%4d\n", PIN_LDR, analogRead(PIN_LDR));
  float t = dht.readTemperature(), h = dht.readHumidity();
  if (isnan(t) || isnan(h)) Serial.println("  DHT22 read FAILED");
  else Serial.printf("  DHT22 %.1f C  %.1f %%\n", t, h);
  delay(2500);
}
