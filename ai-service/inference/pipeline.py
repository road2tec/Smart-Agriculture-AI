"""Decision logic: quality check -> find the fruit -> identify it -> healthy or unhealthy.

Pictures without a recognisable apple or banana return status "unreliable" instead of a guess.
"""
import json
import time
from pathlib import Path

from PIL import Image

from preprocessing.image import quality_problem

from .apple import AppleModel
from .condition import ConditionModel
from .gate import FruitGate
from .locator import Locator

UNRELIABLE = "Unable to identify reliably. Please capture a clearer image."
FRUITS = ("apple", "banana")

# Chosen from the evaluation in tests/evaluate_models.py.
AUTO_FRUIT_MIN = 0.60        # automatic identification needs this much confidence
MANUAL_OTHER_MAX = 0.60      # with a manual selection, reject only clear non-fruit
MANUAL_WRONG_FRUIT = 0.90    # ... or an obvious mix-up between apple and banana


def identify(scores: dict[str, float], requested: str) -> tuple[str | None, str | None]:
    """Return (fruit, None) or (None, rejection reason)."""
    if requested == "auto":
        fruit = max(FRUITS, key=lambda name: scores[name])
        return (fruit, None) if scores[fruit] >= AUTO_FRUIT_MIN else (None, "not_a_supported_fruit")
    if scores["other"] >= MANUAL_OTHER_MAX:
        return None, "not_a_supported_fruit"
    mismatch = "banana" if requested == "apple" else "apple"
    if scores[mismatch] >= MANUAL_WRONG_FRUIT:
        return None, f"looks_like_{mismatch}"
    return requested, None


class Pipeline:
    def __init__(self, models_dir: Path):
        self.registry = json.loads((models_dir / "registry.json").read_text(encoding="utf-8"))
        self.locator = Locator(models_dir / self.registry["locator"]["file"])
        self.gate = FruitGate(models_dir / self.registry["gate"]["dir"])
        apple = AppleModel(models_dir / self.registry["apple"]["file"], models_dir / self.registry["apple"]["labelsFile"])
        self.condition = ConditionModel(models_dir / self.registry["condition"]["file"], apple)

    def info(self) -> dict:
        return {
            key: {
                "name": self.registry[key]["name"],
                "version": self.registry[key]["version"],
                "license": self.registry[key]["license"],
                **({"classes": ["Healthy", "Unhealthy"]} if key == "condition" else {}),
            }
            for key in ("locator", "gate", "condition", "apple")
        }

    def analyse(self, image: Image.Image, requested: str = "auto") -> dict:
        started = time.perf_counter()
        base = {"requestedFruit": requested, "imageWidth": image.width, "imageHeight": image.height}

        def finish(payload):
            return {**base, **payload, "inferenceMs": round((time.perf_counter() - started) * 1000)}

        def reject(reason, **extra):
            return finish({"status": "unreliable", "reason": reason, "message": UNRELIABLE, **extra})

        problem = quality_problem(image)
        if problem:
            return reject(problem)

        # The whole picture plus every region where a fruit might be.
        boxes = [None, *self.locator.regions(image)]
        crops = [image if box is None else image.crop(box) for box in boxes]
        candidates = list(zip(boxes, crops, self.gate.scores(crops)))

        def strength(candidate):
            box, _, scores = candidate
            area = (box[2] - box[0]) * (box[3] - box[1]) / (image.width * image.height)
            fruit = max(scores[name] for name in FRUITS) if requested == "auto" else scores[requested]
            return (round(fruit, 1), area)

        full = candidates[0]
        for box, crop, scores in [*sorted(candidates[1:], key=strength, reverse=True), full]:
            fruit, _ = identify(scores, requested)
            if fruit is None:
                continue
            outcome = self.condition.predict(fruit, crop)
            state = "healthy" if outcome["healthy"] else "unhealthy"
            return finish({
                "status": "ok",
                "fruit": fruit,
                "fruitConfidence": round(scores[fruit], 4),
                "fruitScores": {name: round(value, 4) for name, value in scores.items()},
                "fruitBox": None if box is None else list(box),
                "healthy": outcome["healthy"],
                "category": state,
                "diseaseKey": f"{fruit}_{state}",
                "disease": state.capitalize(),
                "confidence": round(outcome["confidence"], 4),
                "lowCertainty": outcome["lowCertainty"],
                "bbox": None,
                "detections": [],
                "model": {"name": self.registry["condition"]["name"], "version": self.registry["condition"]["version"]},
            })

        scores = full[2]
        return reject(identify(scores, requested)[1], fruitScores={name: round(value, 4) for name, value in scores.items()})
