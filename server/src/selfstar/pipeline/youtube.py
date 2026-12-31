"""YouTube search and download through yt-dlp."""

import io
import re
from pathlib import Path
from typing import Any

from yt_dlp import YoutubeDL
from yt_dlp.utils import YoutubeDLError

from selfstar.config import Settings
from selfstar.models import SearchResult
from selfstar.pipeline.base import Download, PipelineError, Progress

# H.264 plays in every client webview without transcoding.
FORMAT = (
    "bv*[vcodec^=avc1][height<=720]+ba/b[vcodec^=avc1][height<=720]/"
    "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b"
)
NOISE = re.compile(
    r"\s*[(\[|][^)\]|]*\b(official|oficial|video|videoclip|audio|lyrics?|letra|visuali[sz]er|"
    r"remaster(ed)?|hd|h\.?q|4k|mv|m/v)\b[^)\]|]*([)\]|]|$)",
    re.IGNORECASE,
)
ANSI = re.compile(r"\x1b\[[0-9;]*m")


def guess_metadata(title: str, channel: str) -> tuple[str, str]:
    """Guess (track, artist) from a video title such as "Artist - Song (Official Video)"."""
    clean = NOISE.sub("", title).strip() or title.strip()
    parts = re.split(r"\s+[-~\u2013\u2014]\s+", clean, maxsplit=1)
    if len(parts) == 2 and all(parts):
        return re.sub(r"[\"\u201c\u201d]", "", parts[1]).strip(), parts[0].strip()
    artist = re.sub(r"(\s*-\s*Topic|VEVO)$", "", channel).strip()
    return clean, artist


class _Silent:
    """yt-dlp reports errors through exceptions; its console output is not needed."""

    def debug(self, message: str) -> None: ...
    def info(self, message: str) -> None: ...
    def warning(self, message: str) -> None: ...
    def error(self, message: str) -> None: ...


class YouTube:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def _options(self, **extra: Any) -> dict[str, Any]:
        options: dict[str, Any] = {"logger": _Silent(), "noprogress": True, "socket_timeout": 20}
        if self._settings.cookies_file:
            # yt-dlp writes the cookies back on exit. A copy in memory allows a read-only file and
            # keeps searches and downloads from overwriting each other's.
            try:
                options["cookiefile"] = io.StringIO(self._settings.cookies_file.read_text("utf-8"))
            except OSError as error:
                raise PipelineError(f"Cannot read the YouTube cookies file: {error}") from error
        return options | extra

    def search(self, query: str, limit: int) -> list[SearchResult]:
        # Live streams, channels and long videos are discarded, so ask for a few more.
        try:
            with YoutubeDL(self._options(extract_flat=True)) as ydl:
                info = ydl.extract_info(f"ytsearch{limit + 5}:{query}", download=False)
        except YoutubeDLError as error:
            raise _to_pipeline_error(error) from error
        results = []
        for entry in info.get("entries", []):
            duration = entry.get("duration") or 0
            if not 0 < duration <= self._settings.max_duration_s or len(entry["id"]) != 11:
                continue
            channel = entry.get("channel") or entry.get("uploader") or ""
            track, artist = guess_metadata(entry["title"], channel)
            results.append(
                SearchResult(
                    video_id=entry["id"],
                    title=entry["title"],
                    channel=channel,
                    track=track,
                    artist=artist,
                    duration_ms=int(duration * 1000),
                    thumbnail_url=f"https://i.ytimg.com/vi/{entry['id']}/mqdefault.jpg",
                )
            )
        return results[:limit]

    def download(self, video_id: str, target_dir: Path, progress: Progress) -> Download:
        def on_progress(status: dict[str, Any]) -> None:
            total = status.get("total_bytes") or status.get("total_bytes_estimate")
            if total and status["status"] == "downloading":
                progress(min(1.0, status["downloaded_bytes"] / total))

        options = self._options(
            format=FORMAT,
            merge_output_format="mkv",
            outtmpl=str(target_dir / "source.%(ext)s"),
            writethumbnail=True,
            noplaylist=True,
            progress_hooks=[on_progress],
        )
        try:
            with YoutubeDL(options) as ydl:
                url = f"https://www.youtube.com/watch?v={video_id}"
                info = ydl.extract_info(url, download=False)
                self._check_duration(info)
                info = ydl.process_ie_result(info, download=True)
        except YoutubeDLError as error:
            raise _to_pipeline_error(error) from error

        media = Path(info["requested_downloads"][0]["filepath"])
        images = [p for p in target_dir.glob("source.*") if p.suffix in (".webp", ".jpg", ".png")]
        track, artist = guess_metadata(info["title"], info.get("channel") or "")
        return Download(
            media=media,
            cover=images[0] if images else None,
            track=info.get("track") or track,
            artist=info.get("artist") or artist,
        )

    def _check_duration(self, info: dict[str, Any]) -> None:
        duration = info.get("duration")
        if info.get("is_live") or not duration:
            raise PipelineError("Live streams cannot be imported")
        if duration > self._settings.max_duration_s:
            minutes = self._settings.max_duration_s // 60
            raise PipelineError(f"The video is longer than {minutes} minutes")


def _to_pipeline_error(error: YoutubeDLError) -> PipelineError:
    message = ANSI.sub("", str(error)).removeprefix("ERROR: ").strip()
    return PipelineError(message or "YouTube request failed")
