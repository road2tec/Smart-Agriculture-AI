"""Evaluate the full inference pipeline on labelled photos.

Usage:  python tests/evaluate_models.py <folder>
<folder> holds one sub-folder per true label, e.g. apple_unhealthy/, banana_healthy/, other/.
Suffixes are ignored: apple_unhealthy_scab/ counts as apple_unhealthy.
The fruit type is taken from the label; "other" means the picture must be rejected.
"""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ai-service"))

from inference.pipeline import Pipeline  # noqa: E402
from preprocessing.image import InvalidImage, decode  # noqa: E402


def main(folder: Path, report: Path | None):
    pipeline = Pipeline(ROOT / "ai-service" / "models")
    results = []
    for label_dir in sorted(p for p in folder.iterdir() if p.is_dir()):
        label = label_dir.name
        for path in sorted(label_dir.iterdir()):
            try:
                image = decode(path.read_bytes())
            except InvalidImage:
                continue
            modes = ["auto"] if label == "other" else ["auto", label.split("_")[0]]
            for mode in modes:
                out = pipeline.analyse(image, mode)
                if out["status"] != "ok":
                    verdict = "correct_rejection" if label == "other" else "rejected"
                else:
                    verdict = "correct" if out["diseaseKey"] == "_".join(label.split("_")[:2]) else "wrong"
                results.append({
                    "file": path.name, "label": label, "mode": "auto" if mode == "auto" else "manual",
                    "verdict": verdict, "predicted": out.get("diseaseKey"), "confidence": out.get("confidence"),
                    "reason": out.get("reason"),
                })
    summary = defaultdict(Counter)
    for r in results:
        group = "other" if r["label"] == "other" else r["label"].split("_")[0]
        summary[f"{group} / {r['mode']}"][r["verdict"]] += 1
    for name, counts in sorted(summary.items()):
        total = sum(counts.values())
        answered = counts["correct"] + counts["wrong"]
        extra = f", accuracy when answered {counts['correct'] / answered:.1%}" if answered else ""
        print(f"{name:18s} n={total:4d} {dict(counts)}{extra}")
    if report:
        report.write_text(json.dumps(results, indent=1), encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
