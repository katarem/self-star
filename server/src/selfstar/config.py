"""Runtime configuration read from environment variables."""

import os
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_CORS_ORIGINS = (
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:1420",
)
DEVICES = ("auto", "cpu", "cuda")


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    version: str = "dev"
    host: str = "0.0.0.0"
    port: int = 8000
    access_token: str | None = field(default=None, repr=False)
    device: str = "auto"
    whisper_model: str | None = None
    separation_model: str = "htdemucs"
    max_duration_s: int = 900
    cookies_file: Path | None = None
    cors_origins: tuple[str, ...] = DEFAULT_CORS_ORIGINS

    @property
    def songs_dir(self) -> Path:
        return self.data_dir / "songs"

    @property
    def work_dir(self) -> Path:
        return self.data_dir / "work"

    @property
    def database(self) -> Path:
        return self.data_dir / "selfstar.db"

    @classmethod
    def from_env(cls) -> "Settings":
        def env(name: str) -> str | None:
            return os.environ.get(f"SELFSTAR_{name}", "").strip() or None

        device = env("DEVICE") or "auto"
        if device not in DEVICES:
            raise ValueError(f"SELFSTAR_DEVICE must be one of {', '.join(DEVICES)}, got '{device}'")
        cookies = env("YOUTUBE_COOKIES_FILE")
        extra_origins = tuple(
            o.strip() for o in (env("CORS_ORIGINS") or "").split(",") if o.strip()
        )
        return cls(
            data_dir=Path(env("DATA_DIR") or "data").resolve(),
            version=env("VERSION") or "dev",
            host=env("HOST") or "0.0.0.0",
            port=int(env("PORT") or 8000),
            access_token=env("ACCESS_TOKEN"),
            device=device,
            whisper_model=env("WHISPER_MODEL"),
            separation_model=env("SEPARATION_MODEL") or "htdemucs",
            max_duration_s=int(env("MAX_DURATION_SECONDS") or 900),
            cookies_file=Path(cookies) if cookies else None,
            cors_origins=DEFAULT_CORS_ORIGINS + extra_origins,
        )
