"""Runs every stage for a song and writes its package."""

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Protocol

import numpy as np
from numpy.typing import NDArray

from selfstar.config import Settings
from selfstar.models import Line, Song, SongPackage, SongStatus
from selfstar.pipeline import ai, media
from selfstar.pipeline.base import Download, Progress, Report, TimedLine, Transcript
from selfstar.pipeline.lrclib import find_synced_lyrics
from selfstar.pipeline.lyrics import align_lyrics, lines_from_transcript
from selfstar.pipeline.notes import add_notes

log = logging.getLogger(__name__)

# Overall progress at which each stage starts, roughly proportional to its duration.
STAGES = {
    SongStatus.DOWNLOADING: (0.0, 0.15),
    SongStatus.SEPARATING: (0.15, 0.55),
    SongStatus.TRANSCRIBING: (0.55, 0.85),
    SongStatus.ANALYZING: (0.85, 1.0),
}


class Downloader(Protocol):
    def download(self, video_id: str, target_dir: Path, progress: Progress) -> Download: ...


@dataclass(frozen=True)
class Stages:
    """Replaceable stages, so that tests need neither network nor models."""

    separate: Callable[[Path, Path, Path, str, str, Progress], None] = field(default=ai.separate)
    transcribe: Callable[[NDArray[np.float32], str | None, str, Progress], Transcript] = field(
        default=ai.transcribe
    )
    find_lyrics: Callable[[str, str, int], list[TimedLine] | None] = field(
        default=find_synced_lyrics
    )
    track_pitch: Callable[[NDArray[np.float32], str, Progress], NDArray[np.float64]] = field(
        default=ai.track_pitch
    )
    load_mono: Callable[[Path], NDArray[np.float32]] = field(default=ai.load_mono)


class KaraokeProcessor:
    def __init__(
        self, settings: Settings, downloader: Downloader, device: str, stages: Stages | None = None
    ) -> None:
        self._settings = settings
        self._downloader = downloader
        self._device = device
        self._stages = stages or Stages()

    def process(self, song: Song, work_dir: Path, report: Report) -> SongPackage:
        def progress_of(status: SongStatus) -> Progress:
            start, end = STAGES[status]
            report(status, start)
            return lambda fraction: report(status, start + (end - start) * fraction)

        temporary = work_dir / "tmp"
        temporary.mkdir()
        download = self._downloader.download(
            song.id, temporary, progress_of(SongStatus.DOWNLOADING)
        )
        title = song.title or download.track
        artist = song.artist or download.artist
        mix = temporary / "mix.wav"
        media.extract_audio(download.media, mix)
        media.extract_video(download.media, work_dir / "video.mp4")
        if download.cover:
            media.convert_cover(download.cover, work_dir / "cover.jpg")

        progress = progress_of(SongStatus.SEPARATING)
        vocals, instrumental = temporary / "vocals.wav", temporary / "instrumental.wav"
        self._stages.separate(
            mix, vocals, instrumental, self._settings.separation_model, self._device, progress
        )
        media.encode_audio(vocals, work_dir / "vocals.m4a")
        media.encode_audio(instrumental, work_dir / "instrumental.m4a")

        progress = progress_of(SongStatus.TRANSCRIBING)
        mono = temporary / "voice.wav"
        media.ffmpeg("-i", vocals, "-ac", "1", "-ar", str(ai.SAMPLE_RATE), mono)
        voice = self._stages.load_mono(mono)
        duration_ms = len(voice) * 1000 // ai.SAMPLE_RATE
        transcript = self._stages.transcribe(
            voice, self._settings.whisper_model, self._device, progress
        )
        source, lines = self._build_lines(title, artist, duration_ms, transcript)

        progress = progress_of(SongStatus.ANALYZING)
        if lines:
            lines = add_notes(lines, self._stages.track_pitch(voice, self._device, progress))

        package = SongPackage(
            id=song.id,
            title=title,
            artist=artist,
            duration_ms=duration_ms,
            language=transcript.language,
            lyrics_source=source,
            lines=lines,
        )
        (work_dir / "song.json").write_text(package.model_dump_json(by_alias=True), "utf-8")
        for path in temporary.iterdir():
            path.unlink()
        temporary.rmdir()
        return package

    def _build_lines(
        self, title: str, artist: str, duration_ms: int, transcript: Transcript
    ) -> tuple[Literal["lrclib", "whisper", "none"], list[Line]]:
        if not transcript.words:
            return "none", []
        timed = self._stages.find_lyrics(title, artist, duration_ms)
        if timed:
            if aligned := align_lyrics(timed, transcript.words):
                return "lrclib", aligned
            log.info("The published lyrics of %s do not match the video", title)
        return "whisper", lines_from_transcript(transcript.words)
