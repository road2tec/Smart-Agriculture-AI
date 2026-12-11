// Central GPIO assignment for the ESP32 38-pin board.
// Identical copies live in the hardware-test sketches (Arduino cannot include across folders).
#pragma once

#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22
#define PIN_DHT 4
#define PIN_RELAY 26
#define PIN_LDR 34  // ADC1 input-only pin (ADC2 cannot be used while Wi-Fi is on)
// Used only when USE_ADS1115 is 0 (config.h). Power both sensors from 3.3 V.
#define PIN_SOIL 35
#define PIN_WATER 32
#define PIN_GAS 39  // pin "VN". Gas module AO: power the module from 3V3, or use a divider if 5 V.
#define PIN_PH 33  // pH board Po through a divider (10k series, 20k to GND). NEVER connect Po directly.

// ADS1115 (address 0x48: ADDR pin to GND). Power it from 3.3 V.
// NEVER let an input exceed 3.3 V: 5 V modules need a resistor divider on their output.
#define ADS_ADDRESS 0x48
#define ADS_CH_SOIL 0
#define ADS_CH_PH 1    // pH board output through a divider (10k series, 20k to GND)
#define ADS_CH_GAS 2   // gas module AO through a divider (10k series, 20k to GND)
#define ADS_CH_WATER 3
