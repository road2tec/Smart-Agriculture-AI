// Hardware options. Check these against YOUR components before connecting the pump.
#pragma once
#include "pins.h"

// ---- Relay (confirm with hardware-tests/relay_pump_test FIRST) ----
// While RELAY_CONFIRMED is 0 the relay pin is left floating and the pump can never start.
// Confirmed on this kit with the relay VCC on 3V3: LOW switches it on, HIGH switches it off.
// (With VCC on 5 V this module stays on, because 3.3 V is not a full HIGH for it.)
// With a different relay module set RELAY_CONFIRMED 0 and repeat the relay test.
#define RELAY_CONFIRMED 1
#define RELAY_ACTIVE_LOW 1      // 1: relay closes when the input is LOW (most blue modules)
#define RELAY_OFF_BY_FLOATING 0 // 1: release the pin to switch off (5 V modules that stay on at 3.3 V HIGH)

// ---- Analog inputs ----
// 1: soil, pH, gas and water are read through the ADS1115.
// 0: no ADS1115. Soil (GPIO35), water (GPIO32), pH (GPIO33) and gas (GPIO39) are read by the
//    ESP32 itself. None of these signals may exceed 3.3 V.
#define USE_ADS1115 0

// ---- Behaviour ----
#define FIRMWARE_VERSION "1.0.0"
#define SAMPLE_INTERVAL_MS 500
#define DHT_INTERVAL_MS 2500
#define HEARTBEAT_INTERVAL_MS 5000
#define PUMP_STATUS_INTERVAL_MS 10000
#define GAS_WARMUP_MS 120000UL
#define STARTUP_DELAY_SEC 10
#define LOOP_WATCHDOG_SEC 20
#define ADS_VOLTS_PER_BIT 0.000125f  // GAIN_ONE (+/- 4.096 V)
