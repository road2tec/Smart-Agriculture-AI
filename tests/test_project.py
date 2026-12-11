"""Consistency checks across the project."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIRMWARE = ROOT / "esp32-firmware"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_pin_copies_match():
    main = read(FIRMWARE / "main-controller" / "pins.h")
    for sketch in ("sensor_test", "relay_pump_test"):
        assert read(FIRMWARE / "hardware-tests" / sketch / "pins.h") == main


def test_mqtt_topics_match_between_firmware_and_backend():
    backend = set(re.findall(r"'(agriculture/[a-z/]+)'", read(ROOT / "backend" / "src" / "services" / "mqttService.js")))
    firmware = set(re.findall(r'"(agriculture/[a-z/]+)"', read(FIRMWARE / "main-controller" / "main-controller.ino")))
    assert backend == firmware
    assert len(backend) == 8


def test_every_result_has_suggestions():
    suggestions = read(ROOT / "backend" / "src" / "services" / "suggestions.js")
    for fruit in ("apple", "banana"):
        for state in ("healthy", "unhealthy"):
            assert f"{fruit}_{state}:" in suggestions


def test_relay_matches_the_tested_kit():
    config = read(FIRMWARE / "main-controller" / "config.h").replace("\r", "")
    for line in ("RELAY_CONFIRMED 1", "RELAY_ACTIVE_LOW 1", "RELAY_OFF_BY_FLOATING 0"):
        assert re.search(rf"^#define {line}\b", config, re.M)


def test_no_secrets_in_templates():
    env = read(ROOT / ".env.example")
    # JWT_SECRET is created per laptop. The broker password is a deliberate shared classroom value,
    # because the flashed boards must work with any student laptop.
    assert re.search(r"^JWT_SECRET=\r?$", env, re.M) and re.search(r"^MQTT_PASSWORD=agri-classroom-2026\r?$", env, re.M)
    registry = json.loads(read(ROOT / "ai-service" / "models" / "registry.json"))
    assert {"locator", "gate", "apple", "condition"} <= set(registry)
