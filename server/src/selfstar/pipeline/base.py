"""Contracts shared by the pipeline stages."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from selfstar.models import SearchResult, Song, SongPackage, SongStatus

type Report = Callable[[SongStatus, float], None]
type Progress = Callable[[float], None]


class PipelineError(Exception):
    """An expected failure whose message is meant for the user."""


@dataclass(frozen=True)
class Download:
    media: Path
    cover: Path | None
    track: str
    artist: str


@dataclass(frozen=True)
class HeardWord:
    """A word recognised in the vocal stem."""

    start_ms: int
    end_ms: int
    text: str
    ends_segment: bool = False


@dataclass(frozen=True)
class Transcript:
    language: str | None
    words: list[HeardWord]


@dataclass(frozen=True)
class TimedLine:
    """A lyrics line with its start time. An empty text marks where singing stops."""

    start_ms: int
    text: str


class SongProcessor(Protocol):
    def process(self, song: Song, work_dir: Path, report: Report) -> SongPackage:
        """Leave the finished song files in ``work_dir`` and return its package."""
        ...


class VideoSearch(Protocol):
    def search(self, query: str, limit: int) -> list[SearchResult]: ...
