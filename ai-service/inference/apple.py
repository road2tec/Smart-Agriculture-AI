"""Apple fruit disease classifier (pretrained EfficientNet-B0, TFLite), used to judge apple health.

The network has 17 outputs over four fruits; only the four apple outputs are used, and
the probability mass that falls outside them is treated as a sign of unreliability.
"""
import threading
from pathlib import Path

import numpy as np
from ai_edge_litert.interpreter import Interpreter
from PIL import Image

CLASSES = {
    "APPLE_Blotch_Apple": ("apple_blotch", "Apple blotch", "disease"),
    "APPLE_Healthy_Apple": ("apple_healthy", "Healthy", "healthy"),
    "APPLE_Rot_Apple": ("apple_rot", "Fruit rot (black / bitter rot type)", "disease"),
    "APPLE_Scab_Apple": ("apple_scab", "Apple scab", "disease"),
}


class AppleModel:
    def __init__(self, weights: Path, labels: Path):
        self.labels = [line.strip() for line in labels.read_text(encoding="utf-8").splitlines() if line.strip()]
        self.interpreter = Interpreter(model_path=str(weights))
        self.interpreter.allocate_tensors()
        self.input = self.interpreter.get_input_details()[0]
        self.output = self.interpreter.get_output_details()[0]
        if self.output["shape"][-1] != len(self.labels):
            raise RuntimeError("Apple model output size does not match its label file.")
        self.lock = threading.Lock()  # a TFLite interpreter is not thread safe

    def predict(self, image: Image.Image) -> dict:
        # Keras EfficientNet rescales internally, so it receives raw 0-255 RGB.
        pixels = np.asarray(image.resize((224, 224), Image.BILINEAR), dtype=np.float32)[None]
        with self.lock:
            self.interpreter.set_tensor(self.input["index"], pixels)
            self.interpreter.invoke()
            output = self.interpreter.get_tensor(self.output["index"])[0].copy()
        scores = {label: float(score) for label, score in zip(self.labels, output) if label in CLASSES}
        ranked = [
            {"key": CLASSES[label][0], "label": CLASSES[label][1], "category": CLASSES[label][2], "confidence": score}
            for label, score in sorted(scores.items(), key=lambda item: item[1], reverse=True)
        ]
        return {"ranked": ranked, "appleMass": float(sum(scores.values()))}
