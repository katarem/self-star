"""Bridges song updates from the worker thread to asyncio subscribers."""

import asyncio
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager

from selfstar.models import Song


class SongEvents:
    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._subscribers: defaultdict[str, set[asyncio.Queue[Song]]] = defaultdict(set)

    def bind(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def publish(self, song: Song) -> None:
        """Thread-safe: may be called from the worker."""
        if self._loop and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._dispatch, song)

    def _dispatch(self, song: Song) -> None:
        for queue in self._subscribers.get(song.id, ()):
            queue.put_nowait(song)

    @contextmanager
    def subscribe(self, song_id: str) -> Iterator[asyncio.Queue[Song]]:
        queue: asyncio.Queue[Song] = asyncio.Queue()
        self._subscribers[song_id].add(queue)
        try:
            yield queue
        finally:
            self._subscribers[song_id].discard(queue)
            if not self._subscribers[song_id]:
                del self._subscribers[song_id]
