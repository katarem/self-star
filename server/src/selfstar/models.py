"""Data exchanged with the clients. JSON uses camelCase, Python uses snake_case."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SongStatus(StrEnum):
    QUEUED = "queued"
    DOWNLOADING = "downloading"
    SEPARATING = "separating"
    TRANSCRIBING = "transcribing"
    ANALYZING = "analyzing"
    READY = "ready"
    FAILED = "failed"


FINAL_STATUSES = (SongStatus.READY, SongStatus.FAILED)

VideoId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{11}$")]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class Song(ApiModel):
    """A library entry. Its id is the YouTube video id, which makes imports idempotent."""

    id: str
    video_id: str
    title: str
    artist: str
    duration_ms: int
    status: SongStatus
    progress: float
    error: str | None = None
    has_lyrics: bool = False
    has_notes: bool = False
    created_at: str


class SearchResult(ApiModel):
    video_id: str
    title: str
    channel: str
    track: str = Field(description="Song title guessed from the video title")
    artist: str = Field(description="Artist guessed from the video title or channel")
    duration_ms: int
    thumbnail_url: str
    song_id: str | None = None


class ImportRequest(ApiModel):
    video_id: VideoId
    title: ShortText = ""
    artist: ShortText = ""


class Health(ApiModel):
    status: Literal["ok"] = "ok"
    version: str
    device: str
    auth_required: bool


class Word(ApiModel):
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    text: str


class Note(ApiModel):
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    midi: int = Field(ge=0, le=127)
    word_index: int = Field(ge=0)


class Line(ApiModel):
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    text: str
    words: list[Word]
    notes: list[Note] = []


class SongPackage(ApiModel):
    """Everything a client needs to run a song; served as song.json."""

    schema_version: Literal[1] = 1
    id: str
    title: str
    artist: str
    duration_ms: int
    language: str | None = None
    lyrics_source: Literal["lrclib", "whisper", "none"]
    lines: list[Line]
