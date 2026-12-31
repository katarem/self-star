"""Single background thread that processes queued songs one by one.

One worker is deliberate: the AI models would otherwise compete for the same GPU memory.
"""

import logging
import queue
import shutil
import threading
import time

from selfstar.config import Settings
from selfstar.events import SongEvents
from selfstar.models import SongStatus
from selfstar.pipeline.base import PipelineError, SongProcessor
from selfstar.storage import SongRepository

log = logging.getLogger(__name__)

PROGRESS_INTERVAL_S = 0.25


class Worker:
    def __init__(
        self,
        settings: Settings,
        repository: SongRepository,
        events: SongEvents,
        processor: SongProcessor,
    ) -> None:
        self._settings = settings
        self._repository = repository
        self._events = events
        self._processor = processor
        self._queue: queue.Queue[str | None] = queue.Queue()
        self._thread = threading.Thread(target=self._run, name="song-worker", daemon=True)

    def start(self) -> None:
        shutil.rmtree(self._settings.work_dir, ignore_errors=True)
        for song_id in self._repository.requeue_unfinished():
            self._queue.put(song_id)
        self._thread.start()

    def stop(self) -> None:
        """Ask the thread to end. A song in progress is abandoned and resumes on next start."""
        self._queue.put(None)
        self._thread.join(timeout=2)

    def enqueue(self, song_id: str) -> None:
        self._queue.put(song_id)

    def _run(self) -> None:
        while (song_id := self._queue.get()) is not None:
            # A song deleted while it waited no longer matches and is skipped.
            if self._repository.transition(song_id, SongStatus.QUEUED, SongStatus.DOWNLOADING):
                try:
                    self._process(song_id)
                except Exception:
                    # Not even the failure could be saved, for example with a full disk. The song
                    # resumes on the next start; the rest of the queue must go on.
                    log.exception("Could not record the outcome of song %s", song_id)

    def _process(self, song_id: str) -> None:
        song = self._repository.get(song_id)
        if song is None:
            return
        work_dir = self._settings.work_dir / song_id
        last: tuple[SongStatus | None, float] = (None, 0.0)

        def report(status: SongStatus, progress: float) -> None:
            nonlocal last
            now = time.monotonic()
            if status == last[0] and now - last[1] < PROGRESS_INTERVAL_S:
                return
            last = (status, now)
            self._update(song_id, status=status, progress=round(progress, 3))

        try:
            shutil.rmtree(work_dir, ignore_errors=True)
            work_dir.mkdir(parents=True)
            package = self._processor.process(song, work_dir, report)
            target = self._settings.songs_dir / song_id
            shutil.rmtree(target, ignore_errors=True)
            target.parent.mkdir(parents=True, exist_ok=True)
            work_dir.replace(target)
            self._update(
                song_id,
                status=SongStatus.READY,
                progress=1.0,
                title=package.title,
                artist=package.artist,
                duration_ms=package.duration_ms,
                has_lyrics=bool(package.lines),
                has_notes=any(line.notes for line in package.lines),
            )
        except PipelineError as error:
            shutil.rmtree(work_dir, ignore_errors=True)
            log.warning("Song %s failed: %s", song_id, error)
            self._update(song_id, status=SongStatus.FAILED, error=str(error))
        except Exception as error:
            shutil.rmtree(work_dir, ignore_errors=True)
            log.exception("Unexpected error processing song %s", song_id)
            self._update(
                song_id, status=SongStatus.FAILED, error=f"{type(error).__name__}: {error}"
            )
        finally:
            shutil.rmtree(work_dir, ignore_errors=True)

    def _update(self, song_id: str, **changes: object) -> None:
        self._repository.update(song_id, **changes)
        if song := self._repository.get(song_id):
            self._events.publish(song)
