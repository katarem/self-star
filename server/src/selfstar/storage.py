"""SQLite song library. A connection per operation keeps it safe across threads."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from selfstar.models import FINAL_STATUSES, Song, SongStatus

SCHEMA = """
CREATE TABLE IF NOT EXISTS songs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    has_lyrics INTEGER NOT NULL DEFAULT 0,
    has_notes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
)
"""
UPDATABLE = {
    "title", "artist", "duration_ms", "status", "progress", "error", "has_lyrics", "has_notes",
}  # fmt: skip


class SongRepository:
    def __init__(self, database: Path) -> None:
        self._database = database
        database.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute(SCHEMA)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self._database, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def add(self, song_id: str, title: str, artist: str) -> bool:
        """Queue a new song. Returns False when it was already in the library."""
        with self._connect() as db:
            cursor = db.execute(
                "INSERT OR IGNORE INTO songs (id, title, artist, status, created_at)"
                " VALUES (?, ?, ?, ?, ?)",
                (song_id, title, artist, SongStatus.QUEUED, datetime.now(UTC).isoformat()),
            )
            return cursor.rowcount == 1

    def get(self, song_id: str) -> Song | None:
        with self._connect() as db:
            row = db.execute("SELECT * FROM songs WHERE id = ?", (song_id,)).fetchone()
        return _to_song(row) if row else None

    def find(self, query: str = "") -> list[Song]:
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM songs WHERE instr(lower(artist || ' ' || title), lower(?)) > 0"
                " ORDER BY created_at DESC",
                (query,),
            ).fetchall()
        return [_to_song(row) for row in rows]

    def existing_ids(self, ids: list[str]) -> set[str]:
        marks = ",".join("?" * len(ids))
        with self._connect() as db:
            rows = db.execute(f"SELECT id FROM songs WHERE id IN ({marks})", ids).fetchall()
        return {row["id"] for row in rows}

    def update(self, song_id: str, **changes: Any) -> None:
        unknown = changes.keys() - UPDATABLE
        if unknown:
            raise ValueError(f"Unknown song columns: {sorted(unknown)}")
        assignments = ", ".join(f"{column} = ?" for column in changes)
        with self._connect() as db:
            db.execute(f"UPDATE songs SET {assignments} WHERE id = ?", (*changes.values(), song_id))

    def transition(self, song_id: str, source: SongStatus, target: SongStatus) -> bool:
        """Atomically change the status, only if the song is still in ``source``."""
        with self._connect() as db:
            cursor = db.execute(
                "UPDATE songs SET status = ?, progress = 0, error = NULL"
                " WHERE id = ? AND status = ?",
                (target, song_id, source),
            )
            return cursor.rowcount == 1

    def delete_idle(self, song_id: str) -> bool:
        """Delete a song unless a worker is processing it right now."""
        with self._connect() as db:
            cursor = db.execute(
                "DELETE FROM songs WHERE id = ? AND status IN (?, ?, ?)",
                (song_id, SongStatus.QUEUED, *FINAL_STATUSES),
            )
            return cursor.rowcount == 1

    def requeue_unfinished(self) -> list[str]:
        """Reset songs interrupted by a shutdown and return them, oldest first."""
        with self._connect() as db:
            db.execute(
                "UPDATE songs SET status = ?, progress = 0 WHERE status NOT IN (?, ?)",
                (SongStatus.QUEUED, *FINAL_STATUSES),
            )
            rows = db.execute(
                "SELECT id FROM songs WHERE status = ? ORDER BY created_at", (SongStatus.QUEUED,)
            ).fetchall()
        return [row["id"] for row in rows]


def _to_song(row: sqlite3.Row) -> Song:
    return Song.model_validate({**dict(row), "video_id": row["id"]})
