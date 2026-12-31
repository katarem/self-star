"""Entry point: wires the real implementations and starts the HTTP server."""

import logging
import os
import re

import uvicorn

from selfstar.api import create_app
from selfstar.config import Settings
from selfstar.pipeline.device import resolve_device
from selfstar.pipeline.processor import KaraokeProcessor
from selfstar.pipeline.youtube import YouTube

TOKEN_PARAMETER = re.compile(r"([?&]token=)[^&\s]+")


class RedactToken(logging.Filter):
    """Removes the access token that media and SSE requests carry in their URL."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(
                TOKEN_PARAMETER.sub(r"\1***", arg) if isinstance(arg, str) else arg
                for arg in record.args
            )
        return True


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    settings = Settings.from_env()
    models_dir = settings.data_dir / "models"
    os.environ.setdefault("HF_HOME", str(models_dir / "huggingface"))
    os.environ.setdefault("TORCH_HOME", str(models_dir / "torch"))

    device = resolve_device(settings.device)
    youtube = YouTube(settings)
    app = create_app(settings, KaraokeProcessor(settings, youtube, device), youtube, device)
    config = uvicorn.Config(
        app,
        host=settings.host,
        port=settings.port,
        log_config=None,
        # Progress streams stay open for minutes; Docker kills the process after ten seconds.
        timeout_graceful_shutdown=3,
    )
    logging.getLogger("uvicorn.access").addFilter(RedactToken())
    uvicorn.Server(config).run()


if __name__ == "__main__":
    main()
