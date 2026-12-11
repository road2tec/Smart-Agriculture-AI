"""Download the pretrained weights listed in models/registry.json and verify them.

Weights are pickle files in two cases (.pt, .bin), so every large file is pinned to a
SHA-256 and a file that does not match is deleted instead of being loaded.
"""
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

MODELS = Path(__file__).resolve().parent / "models"
CLIP_BIN_SHA256 = "a63082132ba4f97a80bea76823f544493bffa8082296d62d71581a4feff1576f"
HEADERS = {"User-Agent": "smart-agriculture-setup/1.0"}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch(url: str, target: Path, expected: str | None = None) -> None:
    if target.exists() and (expected is None or sha256(target) == expected):
        print(f"  [ok]       {target.name}")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    print(f"  [download] {target.name}")
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120) as response:
        total = int(response.headers.get("Content-Length") or 0)
        done, shown = 0, -1
        with part.open("wb") as out:
            while chunk := response.read(1 << 20):
                out.write(chunk)
                done += len(chunk)
                if total > 20_000_000 and done * 10 // total > shown:
                    shown = done * 10 // total
                    print(f"             {shown * 10}% of {total // 1_000_000} MB", flush=True)
    if expected is not None and sha256(part) != expected:
        part.unlink()
        raise RuntimeError(f"Checksum mismatch for {target.name}; the upstream file changed.")
    part.replace(target)


def main() -> int:
    registry = json.loads((MODELS / "registry.json").read_text(encoding="utf-8"))
    try:
        condition = registry["condition"]  # supplied with the project; there is nothing to download
        weights = MODELS / condition["file"]
        if not weights.exists() or sha256(weights) != condition["sha256"]:
            raise RuntimeError(f"{weights.name} is missing or damaged. Extract the project ZIP again.")
        print(f"  [ok]       {weights.name}")
        for key in ("locator", "apple"):
            entry = registry[key]
            fetch(entry["url"], MODELS / entry["file"], entry["sha256"])
            if "labelsFile" in entry:
                fetch(entry["labelsUrl"], MODELS / entry["labelsFile"], entry["labelsSha256"])
        gate = registry["gate"]
        for name in gate["files"]:
            url = f"https://huggingface.co/{gate['repo']}/resolve/{gate['revision']}/{name}"
            fetch(url, MODELS / gate["dir"] / name, CLIP_BIN_SHA256 if name == "pytorch_model.bin" else None)
    except Exception as exc:  # network/disk errors must be visible in setup.bat
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    print("All model weights are present and verified.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
