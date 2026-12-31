"""Synced lyrics lookup in the open LRCLIB database."""

import logging
import re

import httpx

from selfstar.pipeline.base import TimedLine

log = logging.getLogger(__name__)

SEARCH_URL = "https://lrclib.net/api/search"
# Videos often add an intro or an outro; the aligner corrects the offset and rejects mismatches.
MAX_DURATION_DELTA_S = 20
TIMESTAMP = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\]")
# Enhanced LRC also times each word, but not reliably enough to replace the transcription.
WORD_TIMESTAMP = re.compile(r"<\d+:\d+(?:\.\d+)?>")


def parse_lrc(text: str) -> list[TimedLine]:
    lines = []
    for raw in text.splitlines():
        content = " ".join(WORD_TIMESTAMP.sub(" ", TIMESTAMP.sub("", raw)).split())
        for minutes, seconds in TIMESTAMP.findall(raw):
            lines.append(TimedLine(int(minutes) * 60_000 + round(float(seconds) * 1000), content))
    return sorted(lines, key=lambda line: line.start_ms)


def find_synced_lyrics(track: str, artist: str, duration_ms: int) -> list[TimedLine] | None:
    """Return the synced lyrics with the closest duration. Network errors are not fatal."""
    if not track:
        return None
    queries = [{"track_name": track, "artist_name": artist}, {"q": f"{artist} {track}".strip()}]
    try:
        with httpx.Client(timeout=15, headers={"User-Agent": "karaoke-server"}) as client:
            for params in queries:
                response = client.get(SEARCH_URL, params=params)
                response.raise_for_status()
                candidates = [
                    (abs(item["duration"] - duration_ms / 1000), item["syncedLyrics"])
                    for item in response.json()
                    if item.get("syncedLyrics") and item.get("duration")
                ]
                if candidates:
                    delta, lyrics = min(candidates)
                    if delta <= MAX_DURATION_DELTA_S:
                        return parse_lrc(lyrics)
    except (httpx.HTTPError, ValueError) as error:
        log.warning("LRCLIB lookup failed, using the transcription instead: %s", error)
    return None
