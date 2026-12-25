"""ONNX Runtime inference wrapper using tokenizers (no torch/transformers)."""

import json
import os
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MAX_LENGTH = 128
DEFAULT_CONFIDENCE_THRESHOLD = 0.90

_HERE = Path(__file__).resolve().parent
_CANDIDATES = [
    Path(os.environ["MODEL_DIR"]) if os.environ.get("MODEL_DIR") else None,
    _HERE / "model",          # inside Lambda image: /var/task/model
    _HERE.parent / "model",   # local repo layout: kirayacheck/model
]

_SESSION = None
_TOKENIZER = None
_LABELS = None
_THRESHOLD = None


def _resolve_model_dir() -> Path:
    for p in _CANDIDATES:
        if p and (p / "model.onnx").exists():
            return p
    raise FileNotFoundError("Could not locate model directory containing model.onnx")


def load_threshold() -> float:
    """Return the validation-selected confidence threshold."""
    global _THRESHOLD
    if _THRESHOLD is not None:
        return _THRESHOLD
    env_thr = os.environ.get("CONFIDENCE_THRESHOLD")
    if env_thr:
        _THRESHOLD = float(env_thr)
        return _THRESHOLD
    model_dir = _resolve_model_dir()
    thr_path = model_dir / "threshold.json"
    if thr_path.exists():
        data = json.loads(thr_path.read_text(encoding="utf-8"))
        _THRESHOLD = float(data.get("confidence_threshold", DEFAULT_CONFIDENCE_THRESHOLD))
    else:
        _THRESHOLD = DEFAULT_CONFIDENCE_THRESHOLD
    return _THRESHOLD


def _ensure_loaded():
    global _SESSION, _TOKENIZER, _LABELS
    if _SESSION is not None:
        return
    model_dir = _resolve_model_dir()
    _TOKENIZER = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
    _TOKENIZER.enable_truncation(max_length=MAX_LENGTH)
    with open(model_dir / "labels.json", encoding="utf-8") as f:
        _LABELS = json.load(f)
    _SESSION = ort.InferenceSession(
        str(model_dir / "model.onnx"),
        providers=["CPUExecutionProvider"],
    )


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits)
    exp = np.exp(shifted)
    return exp / np.sum(exp)


def predict(clause: str) -> dict:
    """Classify one clause with the quantized DistilBERT ONNX model."""
    _ensure_loaded()
    enc = _TOKENIZER.encode(clause)
    input_ids = np.array([enc.ids], dtype=np.int64)
    attention_mask = np.array([enc.attention_mask], dtype=np.int64)
    logits = _SESSION.run(
        None,
        {"input_ids": input_ids, "attention_mask": attention_mask},
    )[0][0]
    probs = _softmax(logits)
    idx = int(np.argmax(probs))
    clause_type, risk = _LABELS[idx].split("|", 1)
    return {
        "type": clause_type,
        "risk": risk,
        "confidence": round(float(probs[idx]), 4),
    }
