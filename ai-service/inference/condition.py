"""Healthy or unhealthy, for one apple or banana.

Banana: a spoilage classifier (MobileNetV3-Large) alone.
Apple: the same classifier averaged with the apple disease classifier. The first is good on
rot but calls scab and blotch "ripe"; the second finds those but flags many sound apples.
The rules and limits were measured on labelled photos (see README).
"""
import threading
from pathlib import Path

import numpy as np
import torch
import torchvision
from PIL import Image

# Output order of the spoilage network.
CLASSES = ["apple_overripe", "apple_ripe", "apple_rotten", "apple_unripe", "banana_overripe", "banana_ripe", "banana_rotten", "banana_unripe", "unsupported_fruit"]
TEMPERATURE = 0.7081  # calibration of the classifier's probabilities
UNHEALTHY_FROM = {"apple": 0.5, "banana": 0.3}
LOW_CERTAINTY_BELOW = 0.65

MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


class ConditionModel:
    def __init__(self, weights: Path, apple_model):
        network = torchvision.models.mobilenet_v3_large(weights=None)
        network.classifier[-1] = torch.nn.Linear(network.classifier[-1].in_features, len(CLASSES))
        network.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
        self.network = network.eval()
        self.apple = apple_model
        self.lock = threading.Lock()

    def _spoilage(self, fruit: str, image: Image.Image) -> float:
        """Probability that the fruit is rotten, among the states of that fruit."""
        pixels = np.asarray(image.resize((192, 192), Image.BILINEAR), dtype=np.float32) / 255.0
        batch = torch.from_numpy(((pixels - MEAN) / STD).transpose(2, 0, 1))[None]
        batch = torch.cat([batch, batch.flip(3)])  # also the mirrored view, for steadier results
        with self.lock, torch.inference_mode():
            probabilities = torch.softmax(self.network(batch) / TEMPERATURE, dim=1).mean(dim=0)
        own = sum(float(probabilities[i]) for i, name in enumerate(CLASSES) if name.startswith(f"{fruit}_"))
        return float(probabilities[CLASSES.index(f"{fruit}_rotten")]) / own if own else 0.0

    def predict(self, fruit: str, image: Image.Image) -> dict:
        score = self._spoilage(fruit, image)
        if fruit == "apple":
            result = self.apple.predict(image)
            healthy = next(r["confidence"] for r in result["ranked"] if r["category"] == "healthy")
            score = (score + 1 - healthy / max(result["appleMass"], 1e-6)) / 2
        unhealthy = score >= UNHEALTHY_FROM[fruit]
        confidence = min(1.0, max(0.0, score if unhealthy else 1 - score))
        return {"healthy": not unhealthy, "confidence": confidence, "lowCertainty": confidence < LOW_CERTAINTY_BELOW}
