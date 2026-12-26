"""Haki voice cloning server. Stores nothing: each request carries the voice sample and one sentence.

Environment: HAKI_CODE (required) access code; MODEL_DIR; ORIGINS comma separated websites allowed to call it.
"""
import hmac, os, subprocess, threading
import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

CODE = os.environ["HAKI_CODE"]
if len(CODE) < 8:
    raise SystemExit("HAKI_CODE must have at least 8 characters")
DIR = os.environ.get("MODEL_DIR", "model")
RATE, HOP, STEPS, LEVEL = 24000, 256, 32, 0.15
ORIGINS = os.environ.get("ORIGINS", "https://appassets.androidplatform.net").split(",")

gpu = "CUDAExecutionProvider" in ort.get_available_providers()
providers = (["CUDAExecutionProvider"] if gpu else []) + ["CPUExecutionProvider"]
session = lambda name: ort.InferenceSession(os.path.join(DIR, name), providers=providers)
prepare, model, decode = session("F5_Preprocess.onnx"), session("model.onnx" if gpu else "model_int8.onnx"), session("F5_Decode.onnx")
with open(os.path.join(DIR, "vocab.txt"), encoding="utf-8") as f:
    vocab = {line.rstrip("\n"): i for i, line in enumerate(f)}
turn = threading.Lock()  # one sentence at a time


def read_voice(data: bytes) -> np.ndarray:
    """Any phone recording to 24 kHz mono, at most 15 seconds, silence cut from both ends."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-t", "15", "-vn", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"],
                       input=data, capture_output=True, timeout=30)
    x = np.frombuffer(r.stdout[: len(r.stdout) // 4 * 4], np.float32)
    loud = np.flatnonzero(np.abs(x) > 0.03 * np.abs(x).max()) if x.size else x
    if loud.size:
        x = x[max(0, loud[0] - RATE // 10): loud[-1] + RATE // 10]
    if x.size < 4 * RATE or np.sqrt((x ** 2).mean()) < 0.003:
        raise HTTPException(422, "voice")
    return x


def say(voice: np.ndarray, voice_text: str, text: str, speed: float) -> np.ndarray:
    voice = np.clip(voice * (LEVEL / np.sqrt((voice ** 2).mean())), -1, 1)
    ref = voice_text.strip() + " "
    ids = np.array([[vocab.get(c, 0) for c in ref + text]], np.int32)
    ref_frames = voice.size // HOP + 1
    # Very short sentences need some extra room or their first word is swallowed.
    frames = ref_frames + int(max(ref_frames / len(ref) * len(text), 0.9 * RATE / HOP) / speed)
    out = prepare.run(None, {"audio": (voice * 32767).astype(np.int16)[None, None], "text_ids": ids, "max_duration": np.array([frames], np.int64)})
    noise, ref_len = out[0], out[7]
    fixed = dict(zip(["rope_cos_q", "rope_sin_q", "rope_cos_k", "rope_sin_k", "cat_mel_text", "cat_mel_text_drop"], out[1:7]))
    step = np.array([0], np.int32)
    for _ in range(STEPS - 1):
        noise, step = model.run(None, {"noise": noise, **fixed, "time_step.1": step})
    return decode.run(None, {"denoised": noise, "ref_signal_len": ref_len})[0].ravel()


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["POST"], allow_headers=["*"])


def check(auth: str):
    if not hmac.compare_digest(auth.encode(), f"Bearer {CODE}".encode()):
        raise HTTPException(401, "code")


@app.get("/")
def home():
    return {"haki": "ok", "gpu": gpu}


@app.post("/check")
def check_code(authorization: str = Header("")):
    check(authorization)
    return {"ok": True}


@app.post("/speak")
def speak(voice: UploadFile = File(), voice_text: str = Form(max_length=400), text: str = Form(min_length=1, max_length=300),
          speed: float = Form(1.0, ge=0.7, le=1.5), authorization: str = Header("")):
    check(authorization)
    data = voice.file.read(3_000_001)
    if len(data) > 3_000_000:
        raise HTTPException(413, "size")
    x = read_voice(data)
    with turn:
        pcm = say(x, voice_text, text, speed)
    return Response(pcm.astype("<i2").tobytes(), media_type="application/octet-stream", headers={"cache-control": "no-store"})
