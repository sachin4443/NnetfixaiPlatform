FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PADDLE_PDX_MODEL_SOURCE=official

# libgomp1 for PaddlePaddle, libgl1 + libglib2.0-0 for the OpenCV that
# PaddleOCR pulls in, curl for the container healthcheck.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 libgl1 libglib2.0-0 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py ./

# PaddleOCR downloads its detection/recognition models on first use. The
# compose file mounts a volume here so a restart does not re-download them.
VOLUME ["/root/.paddlex"]

EXPOSE 8000

# start-period is long: the first boot downloads models and warms the pipeline.
HEALTHCHECK --interval=30s --timeout=10s --start-period=600s --retries=5 \
    CMD curl -fsS http://localhost:8000/healthz || exit 1

# One worker on purpose: each worker would hold its own copy of the models.
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
