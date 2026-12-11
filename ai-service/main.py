"""FastAPI inference service. Listens on localhost only; the Node backend is its client."""
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

BASE = Path(__file__).resolve().parent
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("YOLO_CONFIG_DIR", str(BASE / ".ultralytics"))
os.environ.setdefault("YOLO_OFFLINE", "true")  # no update checks or telemetry
os.environ.setdefault("YOLO_AUTOINSTALL", "false")  # never pip-install packages at run time

from inference.pipeline import Pipeline  # noqa: E402  (environment must be set first)
from preprocessing.image import MAX_BYTES, InvalidImage, decode  # noqa: E402

log = logging.getLogger("uvicorn.error")
state: dict = {"pipeline": None, "error": None}


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        state["pipeline"] = Pipeline(BASE / "models")
        log.info("Models loaded.")
    except Exception as exc:  # keep serving /health so the dashboard can show why
        state["error"] = f"{type(exc).__name__}: {exc}"
        log.error("Model loading failed: %s. Run setup.bat to download the weights.", state["error"])
    yield


app = FastAPI(title="Fruit disease inference service", lifespan=lifespan)


@app.get("/health")
def health():
    pipeline = state["pipeline"]
    return {
        "service": "agriculture-ai",  # lets clients tell this apart from other programs on the port
        "status": "ok" if pipeline else "error",
        "error": state["error"],
        "models": pipeline.info() if pipeline else None,
    }


@app.post("/predict")
async def predict(image: UploadFile = File(...), fruit: Literal["auto", "apple", "banana"] = Form("auto")):
    pipeline = state["pipeline"]
    if pipeline is None:
        raise HTTPException(503, f"Models are not loaded: {state['error']}")
    data = await image.read(MAX_BYTES + 1)
    try:
        decoded = decode(data)
    except InvalidImage as exc:
        raise HTTPException(422, str(exc)) from exc
    return await run_in_threadpool(pipeline.analyse, decoded, fruit)
