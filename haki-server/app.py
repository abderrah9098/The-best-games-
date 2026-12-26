"""Haki voice cloning server, for a Hugging Face ZeroGPU Space. It stores nothing."""
import base64, hmac, os, subprocess

os.environ.setdefault("GRADIO_ANALYTICS_ENABLED", "False")
import spaces  # must come before torch
import gradio as gr
import numpy as np
import torch
from f5_tts.infer.utils_infer import load_model, load_vocoder
from f5_tts.model import DiT
from huggingface_hub import hf_hub_download

CODE = os.environ.get("HAKI_CODE", "")
RATE, HOP, LEVEL = 24000, 256, 0.1
REPO, REVISION = "SWivid/Habibi-TTS", "3ad11a152851245c002156526c5e1d0b12f2b9d5"
STEPS = int(os.environ.get("STEPS", 32))
device = "cuda" if torch.cuda.is_available() else "cpu"

part = lambda name: hf_hub_download(REPO, f"Specialized/MAR/{name}", revision=REVISION)
model = load_model(DiT, dict(dim=1024, depth=22, heads=16, ff_mult=2, text_dim=512, conv_layers=4),
                   part("model_100000.safetensors"), vocab_file=part("vocab.txt"), device=device)
vocoder = load_vocoder(device=device)


def allowed(code):
    return len(CODE) >= 10 and hmac.compare_digest(code.encode(), CODE.encode())


def read_voice(data):
    """Any phone recording to 24 kHz mono, at most 15 seconds, silence cut from both ends. None if unusable."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-t", "15", "-vn", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"],
                       input=data, capture_output=True, timeout=30)
    x = np.frombuffer(r.stdout[: len(r.stdout) // 4 * 4], np.float32)
    if not x.size or np.sqrt((x ** 2).mean()) < 0.003:
        return None
    loud = np.flatnonzero(np.abs(x) > 0.03 * np.abs(x).max())
    x = x[max(0, loud[0] - RATE // 10): loud[-1] + RATE // 10]
    return x if x.size >= 4 * RATE else None


@spaces.GPU(duration=25)
def say(voice, voice_text, text, speed):
    rms = float(np.sqrt((voice ** 2).mean()))
    audio = torch.from_numpy(voice * max(1.0, LEVEL / rms))[None].to(device)
    ref = voice_text.strip() + " "
    ref_frames = audio.shape[-1] // HOP
    # Very short sentences need some extra room or their first word is swallowed.
    frames = ref_frames + int(max(ref_frames / len(ref.encode()) * len(text.encode()), 0.9 * RATE / HOP) / speed)
    with torch.inference_mode():
        mel, _ = model.sample(cond=audio, text=[ref + text], duration=frames, steps=STEPS, cfg_strength=2.0, sway_sampling_coef=-1.0)
        wave = vocoder.decode(mel.to(torch.float32)[:, ref_frames:, :].permute(0, 2, 1))
    return wave.squeeze().cpu().numpy()


def check(code: str) -> dict:
    return {"ok": True} if allowed(code) else {"error": "code"}


def speak(code: str, voice: str, voice_text: str, text: str, speed: float) -> dict:
    """voice: base64 audio. Returns base64 16-bit mono sound at 24 kHz, or an error word the app understands."""
    if not allowed(code):
        return {"error": "code"}
    if not 0 < len(text) <= 300 or not 0 < len(voice_text) <= 400 or len(voice) > 4_000_000 or not 0.7 <= speed <= 1.5:
        return {"error": "input"}
    try:
        sample = read_voice(base64.b64decode(voice))
    except (ValueError, subprocess.TimeoutExpired):
        sample = None
    if sample is None:
        return {"error": "voice"}
    try:
        wave = say(sample, voice_text, text, speed)
    except Exception as e:
        print(type(e).__name__, str(e)[:300])  # never the text or the voice
        return {"error": "quota" if "quota" in str(e).lower() else "server"}
    return {"rate": RATE, "sound": base64.b64encode((np.clip(wave, -1, 1) * 32767).astype("<i2").tobytes()).decode()}


with gr.Blocks(title="Haki") as app:
    gr.Markdown("# حكي\nالسيرفر يعمل. استعمله من التطبيق." if len(CODE) >= 10 else "# حكي\nينقص السر `HAKI_CODE` (10 رموز على الأقل) في Settings.")
    gr.api(check, api_name="check")
    gr.api(speak, api_name="speak", concurrency_limit=1)

if __name__ == "__main__":
    app.queue(max_size=20).launch()
