/*
  Relay and pump test (115200 baud). RUN THIS FIRST WITH THE PUMP SUPPLY DISCONNECTED.

  Send in the Serial Monitor:
    L  drive the relay input LOW for 3 s, then release
    H  drive the relay input HIGH for 3 s, then release
    X  release the pin now

  Whichever letter makes the relay click and light up tells you the trigger type:
    L -> RELAY_ACTIVE_LOW 1        H -> RELAY_ACTIVE_LOW 0
  Put that in main-controller/config.h and set RELAY_CONFIRMED 1.
  If the relay stays on after a 3 s pulse, set RELAY_OFF_BY_FLOATING 1 (this sketch
  already releases the pin by floating it).
*/
#include "pins.h"

unsigned long releaseAt = 0;

void release() {
  pinMode(PIN_RELAY, INPUT);
  releaseAt = 0;
  Serial.println("released");
}

void pulse(int level) {
  digitalWrite(PIN_RELAY, level);
  pinMode(PIN_RELAY, OUTPUT);
  releaseAt = millis() + 3000;
  Serial.printf("GPIO%d = %s for 3 s\n", PIN_RELAY, level ? "HIGH" : "LOW");
}

void setup() {
  pinMode(PIN_RELAY, INPUT);
  Serial.begin(115200);
  delay(300);
  Serial.println("\nRelay test ready: send L, H or X");
}

void loop() {
  if (Serial.available()) {
    char c = toupper(Serial.read());
    if (c == 'L') pulse(LOW);
    else if (c == 'H') pulse(HIGH);
    else if (c == 'X') release();
  }
  if (releaseAt && (long)(millis() - releaseAt) >= 0) release();
}
