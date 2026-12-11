# IoT Precision Agriculture System with AI Fruit Health Detection

## Quick start on a student laptop (Windows)

1. Copy or clone the project to a short path, for example `C:\Smart-Agriculture-AI`.
2. Once: double-click `1-INSTALL-SOFTWARE.bat`, then close the window.
3. Every time: double-click `2-RUN-PROJECT.bat` (the first run also does the setup).
4. For the hardware: connect the laptop to the same hotspot the boards were flashed with,
   click **Allow** if Windows asks about Node.js, and choose **Real hardware mode** in Settings.

ESP32 sensors and automatic irrigation, ESP32-CAM, apple and banana health checks with
pretrained models, and a local web dashboard (React, Node, MongoDB, FastAPI, MQTT).

## 1. Install once

| Needed | Notes |
|---|---|
| Windows 10/11, 64-bit | |
| Node.js 22.19 or newer | https://nodejs.org (LTS) |
| Python 3.12 (64-bit) | tick "Add python.exe to PATH" |
| MongoDB Community Server | keep "Install as a Service" |
| Arduino IDE 2 | only for flashing the boards |
| Mosquitto (optional) | `winget install EclipseFoundation.Mosquitto`; without it a built-in broker is used |

Internet is needed during setup (about 2 GB). Afterwards everything runs offline.

## 2. Run

1. Double-click `setup.bat` and wait for "Setup complete".
2. Double-click `start.bat`. The browser opens http://localhost:5173.
3. The first visit asks you to create the owner account.
4. `stop.bat` stops everything. Logs are in `logs\`.

The system starts in **simulation mode**, so every page works without hardware. Fruit health
detection is real in both modes (upload a photo or use the laptop webcam).

If Windows asks whether to allow Node.js or Mosquitto through the firewall, allow it on
**Private networks**, otherwise the ESP32 cannot reach the broker.

## 3. Check your parts BEFORE wiring

These could not be determined from the part list. Confirm each one.

| Check | Why it matters |
|---|---|
| Adapter voltage and current | feeds the buck converter and the pump |
| Pump voltage and current | must match its supply; must be within the relay rating |
| Relay trigger type | run `relay_pump_test`; the pump is disabled until you set it |
| pH board and gas module output voltage | 5 V boards can output up to 5 V, which damages the 3.3 V inputs |
| Water sensor type | rain board (reads lower when wet) or level strip (reads higher) |
| LDR: module or bare resistor | a bare LDR needs a 10 kΩ resistor to form a divider |
| ESP32-CAM variant | firmware assumes AI-Thinker with OV2640 |
| BMS module | **not used**: it only manages a battery pack. Leave it unconnected unless you add one |

**Small parts you will also need** (not on your list): four resistors (2 × 10 kΩ,
2 × 20 kΩ) for the pH and gas dividers, one 1N4007 diode across the pump, pH 4 and pH 7
buffer solutions, and an ESP32-CAM USB adapter (or a USB-to-serial module) to flash it.

## 4. Wiring

Set the buck converter output to **5.0 V with a multimeter before connecting anything**.

| From | To |
|---|---|
| Buck 5 V / GND | ESP32 VIN / GND, ESP32-CAM 5V / GND, relay VCC / GND, gas module VCC, pH board VCC |
| ESP32 3V3 | ADS1115 VDD, soil sensor VCC, water sensor VCC, LDR module VCC, DHT22 VCC |
| ESP32 GPIO21 / GPIO22 | ADS1115 SDA / SCL (ADDR to GND) |
| ESP32 GPIO4 | DHT22 data (10 kΩ pull-up to 3V3 if the sensor has no board) |
| ESP32 GPIO34 | LDR analog output |
| ESP32 GPIO26 | relay IN |
| ADS1115 A0 | soil sensor analog output |
| ADS1115 A1 | pH output **through divider** |
| ADS1115 A2 | gas analog output **through divider** |
| ADS1115 A3 | water sensor analog output |

**Without the ADS1115** (the setting `USE_ADS1115 0` in `main-controller/config.h`, which is the
current setting): connect the soil sensor analog output to **GPIO35** and the water sensor output to
**GPIO32**, both sensors powered from 3V3. The pH board is powered from 5 V and its `Po` output goes
through the divider below to **GPIO33**, and the gas module output to **GPIO39** (pin `VN`) the same way.
Without resistors, both boards may be powered from 3V3 and wired directly; their readings are then
only indicative. After the
ADS1115 is soldered and wired as in the table, set `USE_ADS1115 1` and upload again.

**Relay on the tested kit:** relay VCC goes to the ESP32 **3V3** line, not 5 V. On 5 V this module did not
switch off with the ESP32's 3.3 V signal. The pump keeps its own separate supply.
**Not yet working on this kit:** the relay clicks from the website, but the pump has not run through the relay
contacts (it runs when wired straight to a 5 V supply). Check the screw terminals; if the relay shows only its
light and no click at 3.3 V, use a 3.3 V relay module and repeat the relay test.

Divider (for A1 and A2):

```
sensor output ---[10 kΩ]---+--- ADS1115 input
                           |
                        [20 kΩ]
                           |
                          GND
```

Pump circuit, kept separate from the logic supply wires:

```
pump supply (+) --- relay COM      relay NO --- pump (+)      pump (-) --- pump supply (-)
1N4007 across the pump terminals: stripe (cathode) to pump (+)
```

- All grounds (adapter, buck, ESP32, ADS1115, sensors, relay) are connected together.
- Never route pump current through the breadboard if it exceeds about 1 A.
- Supply capacity: allow at least 2 A at 5 V for the two boards, relay and gas heater, plus the pump's own current.
- Keep mains and water away from the electronics enclosure. Do not run the pump dry:
  there is no tank-level sensor.

## 5. Flash the boards

In Arduino IDE: add `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
under *Preferences → Additional boards*, install **esp32 by Espressif**, and install the
libraries **PubSubClient, ArduinoJson, DHT sensor library, Adafruit Unified Sensor,
Adafruit ADS1X15**.

`setup.bat` creates `secrets.h` next to each sketch. Add your Wi-Fi name and password (2.4 GHz only).
The main controller has `MQTT_HOST "auto"`, so it finds the laptop by itself.

For the main ESP32, set **Tools → Flash Mode → DIO** and **Flash Frequency → 40MHz**. Some boards
(including the one this project was built with) restart endlessly with `Failed to set QIE bit` in
the default QIO mode.

Flash in this order (Serial Monitor at 115200):

| Sketch | Board | Purpose |
|---|---|---|
| `hardware-tests/relay_pump_test` | ESP32 Dev Module | find the relay trigger type, **pump supply disconnected** |
| `hardware-tests/sensor_test` | ESP32 Dev Module | check every sensor; warns if an input is above 3.3 V |
| `hardware-tests/mqtt_test` | ESP32 Dev Module | check Wi-Fi and broker |
| `main-controller` | ESP32 Dev Module | set `RELAY_*` in `config.h` first |
| `esp32-camera` | AI Thinker ESP32-CAM | the website finds its address by itself |

## 6. First use with hardware

1. *Settings* → **Real hardware mode**.
2. *Hardware → Connections* → **Test all**.
3. *ESP32-CAM* page: the camera address fills in by itself within about 15 seconds.
4. *Hardware → Calibration*: soil (dry and wet), pH (two buffers), gas, light, water.
   Automatic irrigation does not start until soil is marked calibrated.
5. *Irrigation*: try manual ON/OFF while watching the pump, then switch to automatic.

### Using another laptop (no upload needed)

The boards that were already flashed work with any laptop running this project.

1. Connect the laptop to the **same Wi-Fi name and password that was flashed into the boards**
   (a phone hotspot is the easiest, 2.4 GHz).
2. Run `setup.bat` once (needs internet), then `start.bat`.
3. If Windows asks about **Node.js** network access, tick private and public and click **Allow**.
4. *Settings* → **Real hardware mode**, then power the boards.

Run the project on **only one laptop at a time** on that Wi-Fi, otherwise a board may pick the other one.
The broker password in `.env.example` is a shared classroom value: anyone with the project files can
read it, so use this setup only on your own network. Auto-find uses UDP port 47810.

## 7. Irrigation safety rules (enforced on the ESP32)

Pump is off at boot and waits 10 s. It stops or will not start when: the soil sensor is
invalid, rain is detected, the water sensor is invalid (when used for rain), the maximum
runtime passes (also enforced by a hardware timer), the mode changes, or the connection
drops during a manual run. After a run, automatic mode rests for the cooldown time.
Manual ON commands only work for the current connection, so old commands cannot fire later.

## 8. What the AI can and cannot do

It answers one question for **apple and banana** fruit: **healthy or unhealthy**. It does not
name diseases, grade severity or see inside the fruit.

How a picture is analysed: a YOLO11n detector finds where the fruit is (also on a phone or
monitor screen), CLIP checks that it is an apple or banana, then:

- **Banana:** a MobileNetV3 spoilage classifier (from the earlier FreshChain project).
- **Apple:** that classifier averaged with an apple disease classifier, because the first
  misses scab and blotch and the second flags many sound apples.

Ripe, unripe and overripe fruit count as healthy; rot (and apple scab/blotch) as unhealthy.
A result under 65% confidence is marked "low certainty".

Measured with `tests/evaluate_models.py` (whole pipeline; "answered" excludes
"unable to identify"):

| Photos | Fruit chosen | Answered | Correct of answered |
|---|---|---|---|
| Banana, held-out dataset photos (167) | manual | 161 | 97% |
| Banana, held-out dataset photos (167) | automatic | 152 | 96% |
| Apple, held-out and external photos (270) | manual | 242 | 92% |
| Apple, held-out and external photos (270) | automatic | 219 | 90% |
| Apple disease photos (52) | manual | 47 | 96% |
| Apple on a phone shown to a camera, simulated (84) | manual | 72 | 90% |
| Apple on a phone shown to a camera, simulated (84) | automatic | 64 | 77% |
| Banana on a phone shown to a camera, simulated (80) | manual | 64 | 78% |

Read these with care:

- The rules and thresholds were chosen using some of these photos, so expect somewhat worse
  results on new ones.
- The "phone" frames are computer-made composites, not real webcam captures.
- **Rotten bananas are the weak case on a phone screen:** only 13 of 40 were correctly called
  unhealthy; 14 were wrong or healthy and the rest unanswered (manual selection).
- **Other round red fruit can be mistaken for apples:** 13 of 24 tomato photos got an apple
  result. Hands, people, rooms and documents are rejected.
- None of this was measured with your ESP32-CAM. Image quality will be lower.

Treat every result as a hint, not a diagnosis.

## 9. Other limits

- Gas values are a relative level, not a concentration or air-quality index.
- pH needs a liquid or a prepared soil-water sample; probes must not be left in dry soil.
- Water volume is not measured (no flow sensor).
- The dashboard is for this computer only (localhost). The MQTT broker is reachable on
  your Wi-Fi, protected by a password but not encrypted: use a trusted network.

## 10. Tests

```
cd backend && npm test                                          (needs MongoDB running)
ai-service\.venv\Scripts\python.exe -m pytest tests -q          (needs the downloaded models)
cd frontend && npm run build
powershell -File scripts\compile-firmware.ps1                   (needs arduino-cli)
```

Model licences and sources: `ai-service/models/NOTICE.md`.
