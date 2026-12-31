# syntax=docker/dockerfile:1
# TORCH selects the AI stack: "cu128" for NVIDIA GPUs, "cpu" for everything else.
ARG TORCH=cu128

FROM ghcr.io/astral-sh/uv:0.12-python3.12-trixie-slim AS build
ARG TORCH
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project --extra "$TORCH"
COPY README.md ./
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-editable --extra "$TORCH"

FROM python:3.12-slim-trixie
ARG VERSION=dev
# yt-dlp needs a JavaScript runtime to solve YouTube's challenges.
COPY --from=denoland/deno:bin-2.6.3 /deno /usr/local/bin/deno
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 1000 --create-home selfstar \
    && install -d -o selfstar -g selfstar /data
COPY --from=build /app/.venv /app/.venv
# CTranslate2 finds the CUDA libraries that PyTorch brings only through the loader path.
ENV PATH=/app/.venv/bin:$PATH \
    LD_LIBRARY_PATH=/app/.venv/lib/python3.12/site-packages/nvidia/cublas/lib:/app/.venv/lib/python3.12/site-packages/nvidia/cudnn/lib \
    NUMBA_CACHE_DIR=/tmp/numba \
    PYTHONUNBUFFERED=1 \
    SELFSTAR_DATA_DIR=/data \
    SELFSTAR_VERSION=$VERSION
USER selfstar
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
CMD ["selfstar"]
