"""Image decoding and basic quality checks."""
import io

import cv2
import numpy as np
from PIL import Image, ImageOps

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 40_000_000
MIN_SIDE = 96
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "BMP"}


class InvalidImage(ValueError):
    pass


def decode(data: bytes) -> Image.Image:
    if not data:
        raise InvalidImage("The image is empty.")
    if len(data) > MAX_BYTES:
        raise InvalidImage("The image is larger than 10 MB.")
    try:
        image = Image.open(io.BytesIO(data))
        if image.format not in ALLOWED_FORMATS:
            raise InvalidImage("Only JPEG, PNG, WEBP and BMP images are supported.")
        if image.width * image.height > MAX_PIXELS:
            raise InvalidImage("The image resolution is too large.")
        image = ImageOps.exif_transpose(image).convert("RGB")
    except InvalidImage:
        raise
    except Exception as exc:  # Ultralytics patches Image.open and can raise unrelated errors for bad data
        raise InvalidImage("The file is not a readable image.") from exc
    if min(image.size) < MIN_SIDE:
        raise InvalidImage(f"The image must be at least {MIN_SIDE} x {MIN_SIDE} pixels.")
    return image


def quality_problem(image: Image.Image) -> str | None:
    """Return a reason when a frame is too dark, washed out or blurred to analyse."""
    gray = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2GRAY)
    scale = 480 / max(gray.shape)
    if scale < 1:
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    mean = float(gray.mean())
    if mean < 30:
        return "too_dark"
    if mean > 245:
        return "overexposed"
    if float(cv2.Laplacian(gray, cv2.CV_64F).var()) < 12:
        return "blurred"
    return None
