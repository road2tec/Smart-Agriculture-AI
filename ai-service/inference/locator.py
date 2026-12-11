"""Find where the fruit is, so the other models see a close-up instead of the whole room.

A general-purpose YOLO (COCO classes) only proposes regions. It never judges health, and
every proposal is still checked by the fruit gate before the condition model sees it.
"""
from PIL import Image
from ultralytics import YOLO

# Damaged or unusual fruit is often given one of the other labels, so they are checked too.
FRUIT_LIKE = {"apple", "banana", "orange", "sports ball", "donut", "cake"}
# A photo of fruit shown on a phone or monitor: look again inside these.
SCREENS = {"cell phone", "tv", "laptop", "book", "remote"}
FRUIT_MIN = 0.05
SCREEN_MIN = 0.15
PAD = 0.08
MAX_REGIONS = 8


def _iou(a, b):
    width = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    height = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    shared = width * height
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - shared
    return shared / union if union else 0.0


def pad_box(box, size, pad=PAD):
    x1, y1, x2, y2 = box
    dx, dy = (x2 - x1) * pad, (y2 - y1) * pad
    return (max(0, int(x1 - dx)), max(0, int(y1 - dy)), min(size[0], int(x2 + dx)), min(size[1], int(y2 + dy)))


class Locator:
    def __init__(self, weights):
        self.model = YOLO(str(weights), task="detect")
        wanted = FRUIT_LIKE | SCREENS
        self.classes = [index for index, name in self.model.names.items() if name in wanted]

    def _detect(self, image):
        result = self.model.predict(image, conf=FRUIT_MIN, iou=0.5, imgsz=640, classes=self.classes, device="cpu", verbose=False)[0]
        return [(result.names[int(b.cls)], float(b.conf), [float(v) for v in b.xyxy[0].tolist()]) for b in result.boxes]

    def regions(self, image: Image.Image) -> list[tuple[int, int, int, int]]:
        """Candidate fruit boxes, best first."""
        fruit, screens = [], []
        for name, confidence, box in self._detect(image):
            if name in FRUIT_LIKE:
                fruit.append((confidence, box))
            elif confidence >= SCREEN_MIN:
                screens.append((confidence, box))
        for confidence, box in sorted(screens, reverse=True)[:2]:
            screen = pad_box(box, image.size, 0)
            if min(screen[2] - screen[0], screen[3] - screen[1]) < 64:
                continue
            offset = lambda b: [b[0] + screen[0], b[1] + screen[1], b[2] + screen[0], b[3] + screen[1]]
            fruit += [(c, offset(b)) for n, c, b in self._detect(image.crop(screen)) if n in FRUIT_LIKE]
            fruit.append((0.04, list(screen)))  # the whole screen, in case nothing is found inside it

        candidates = [box for _, box in sorted(fruit, reverse=True)]
        chosen: list = []
        for box in candidates:
            padded = pad_box(box, image.size)
            if min(padded[2] - padded[0], padded[3] - padded[1]) < 48:
                continue
            if all(_iou(padded, other) < 0.7 for other in chosen):
                chosen.append(padded)
        return chosen[:MAX_REGIONS]
