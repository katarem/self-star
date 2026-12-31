import subprocess
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from selfstar.api import create_app
from selfstar.config import Settings
from selfstar.models import SearchResult
from selfstar.pipeline.base import Download, HeardWord, PipelineError, TimedLine, Transcript
from selfstar.pipeline.processor import KaraokeProcessor, Stages

VIDEO_ID = "abcdefghijk"
DURATION_S = 4


class FakeYouTube:
    def __init__(self) -> None:
        self.failure: str | None = None
        self.downloads = 0

    def search(self, query, limit):
        if self.failure:
            raise PipelineError(self.failure)
        return [
            SearchResult(
                video_id=VIDEO_ID, title="Band - Tune", channel="Band", track="Tune",
                artist="Band", duration_ms=4000, thumbnail_url="https://example.test/a.jpg",
            )
        ][:limit]  # fmt: skip

    def download(self, video_id, target_dir, progress):
        self.downloads += 1
        if self.failure:
            raise PipelineError(self.failure)
        media = target_dir / "source.mkv"
        subprocess.run(
            ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=1280x960:r=10",
             "-f", "lavfi", "-i", "sine=frequency=440", "-t", str(DURATION_S),
             "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", str(media)],
            check=True,
        )  # fmt: skip
        cover = target_dir / "source.png"
        subprocess.run(
            ["ffmpeg", "-v", "error", "-i", str(media), "-frames:v", "1", str(cover)], check=True
        )
        progress(1.0)
        return Download(media=media, cover=cover, track="Tune", artist="Band")


def fake_separate(mix: Path, vocals: Path, instrumental: Path, model, device, progress) -> None:
    vocals.write_bytes(mix.read_bytes())
    instrumental.write_bytes(mix.read_bytes())
    progress(1.0)


def fake_stages(
    words: list[HeardWord] | None = None, lyrics: list[TimedLine] | None = None
) -> Stages:
    if words is None:
        words = [HeardWord(500, 1000, "hello"), HeardWord(1000, 1500, "world")]
    return Stages(
        separate=fake_separate,
        transcribe=lambda voice, model, device, progress: Transcript(
            "en" if words else None, words
        ),
        find_lyrics=lambda track, artist, duration_ms: lyrics,
        track_pitch=lambda voice, device, progress: np.full(DURATION_S * 100, 69.0),
        load_mono=lambda path: np.zeros(DURATION_S * 16_000, dtype=np.float32),
    )


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(data_dir=tmp_path)


@pytest.fixture
def youtube() -> FakeYouTube:
    return FakeYouTube()


@pytest.fixture
def make_client(settings, youtube) -> Iterator[Callable[..., TestClient]]:
    opened: list[TestClient] = []

    def make(custom: Settings | None = None, stages: Stages | None = None) -> TestClient:
        used = custom or settings
        processor = KaraokeProcessor(used, youtube, "cpu", stages or fake_stages())
        client = TestClient(create_app(used, processor, youtube, "cpu"))
        client.__enter__()
        opened.append(client)
        return client

    yield make
    for client in opened:
        client.__exit__(None, None, None)


def wait_until_done(client: TestClient, song_id: str = VIDEO_ID, headers=None) -> dict:
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        song = client.get(f"/api/songs/{song_id}", headers=headers).json()
        if song["status"] in ("ready", "failed"):
            return song
        time.sleep(0.05)
    raise AssertionError(f"Song still {song['status']}")
