# CPU build. For an NVIDIA GPU use a CUDA base image, onnxruntime-gpu, and model.onnx instead of model_int8.onnx.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Habibi-TTS Moroccan model (SWivid, labelled Apache-2.0), ONNX export pinned to one revision.
RUN mkdir model && for f in F5_Preprocess.onnx model_int8.onnx F5_Decode.onnx vocab.txt; do curl -fsSL -o model/$f https://huggingface.co/OpenVoiceOS-Model-Exports/f5tts-ar_ma-habibi_mar-graphemes/resolve/9c7c35898d64310bd8805e46be7944af8db1cf2b/$f || exit 1; done
COPY server.py .
RUN useradd -m haki
USER haki
EXPOSE 7860
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "7860", "--no-access-log"]
