"""AI service tests with the real pretrained models.

Run:  ai-service\\.venv\\Scripts\\python.exe -m pytest tests -q
"""
import io
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ai-service"))

import main  # noqa: E402
from inference.pipeline import UNRELIABLE, identify  # noqa: E402
from preprocessing.image import InvalidImage, decode, quality_problem  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures"


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as test_client:
        yield test_client


def encode(image: Image.Image, fmt="JPEG") -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, fmt)
    return buffer.getvalue()


def predict(client, data: bytes, fruit="auto"):
    return client.post("/predict", files={"image": ("x.jpg", data)}, data={"fruit": fruit})


def noise():
    return Image.fromarray(np.random.default_rng(1).integers(0, 255, (320, 320, 3), dtype=np.uint8))


def test_fruit_identification_rules():
    assert identify({"apple": 0.9, "banana": 0.05, "other": 0.05}, "auto") == ("apple", None)
    assert identify({"apple": 0.4, "banana": 0.3, "other": 0.3}, "auto") == (None, "not_a_supported_fruit")
    assert identify({"apple": 0.1, "banana": 0.6, "other": 0.3}, "apple") == ("apple", None)
    assert identify({"apple": 0.1, "banana": 0.1, "other": 0.8}, "apple") == (None, "not_a_supported_fruit")
    assert identify({"apple": 0.02, "banana": 0.97, "other": 0.01}, "apple") == (None, "looks_like_banana")


def test_image_validation_and_quality():
    with pytest.raises(InvalidImage):
        decode(b"")
    with pytest.raises(InvalidImage):
        decode(b"this is not an image")
    with pytest.raises(InvalidImage):
        decode(encode(Image.new("RGB", (20, 20))))
    assert quality_problem(Image.new("RGB", (300, 300), (5, 5, 5))) == "too_dark"
    assert quality_problem(Image.new("RGB", (300, 300), (255, 255, 255))) == "overexposed"
    assert quality_problem(noise().filter(ImageFilter.GaussianBlur(12))) == "blurred"
    assert quality_problem(noise()) is None


def test_health_lists_models_and_classes(client):
    body = client.get("/health").json()
    assert body["status"] == "ok", body["error"]
    assert body["models"]["condition"]["classes"] == ["Healthy", "Unhealthy"]


def test_rejects_bad_uploads(client):
    assert predict(client, b"junk").status_code == 422
    assert predict(client, encode(noise()), fruit="tomato").status_code == 422


@pytest.mark.parametrize("fruit", ["auto", "apple", "banana"])
def test_unsupported_images_are_never_diagnosed(client, fruit):
    drawing = Image.new("RGB", (400, 300), "white")
    pen = ImageDraw.Draw(drawing)
    for y in range(30, 270, 24):
        pen.text((20, y), "Invoice 2041  total due 1500  thank you for your business", fill="black")
    body = predict(client, encode(drawing), fruit).json()
    assert body["status"] == "unreliable"
    assert body["message"] == UNRELIABLE
    assert "disease" not in body


@pytest.mark.parametrize("label", sorted(p.stem for p in FIXTURES.glob("*.jpg")))
def test_genuine_fruit_photos(client, label):
    fruit, state = label.split("_")[:2]
    body = predict(client, (FIXTURES / f"{label}.jpg").read_bytes()).json()
    assert body["status"] == "ok", body
    assert body["fruit"] == fruit
    assert body["diseaseKey"] == f"{fruit}_{state}"
    assert body["healthy"] is (state == "healthy")
    assert 0 < body["confidence"] <= 1


@pytest.mark.parametrize("label", ["apple_healthy", "banana_unhealthy"])
def test_small_fruit_is_located(client, label):
    """A fruit that fills only part of a webcam-sized frame is found and boxed."""
    photo = Image.open(FIXTURES / f"{label}.jpg").convert("RGB")
    photo.thumbnail((460, 340))
    frame = Image.new("RGB", (1280, 720), (150, 145, 140))
    frame.paste(photo, (400, 180))
    body = predict(client, encode(frame)).json()
    assert body["status"] == "ok", body
    assert body["fruit"] == label.split("_")[0]
    box = body["fruitBox"]
    assert box and box[0] >= 300 and box[2] <= 960, body
