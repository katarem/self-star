"""ffmpeg helpers."""

import json
import subprocess
from pathlib import Path

from selfstar.pipeline.base import PipelineError

AAC = ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]


def _run(command: list[str]) -> str:
    try:
        return subprocess.run(command, check=True, capture_output=True, text=True).stdout
    except FileNotFoundError as error:
        raise PipelineError(f"{command[0]} is not installed") from error
    except subprocess.CalledProcessError as error:
        lines = error.stderr.strip().splitlines()
        reason = lines[-1] if lines else f"exit code {error.returncode}"
        raise PipelineError(f"{command[0]} failed: {reason}") from error


def ffmpeg(*arguments: str | Path) -> None:
    _run(["ffmpeg", "-nostdin", "-v", "error", "-y", *map(str, arguments)])


def probe(path: Path) -> dict[str, dict[str, object]]:
    """Return the first stream of each type, keyed by type."""
    output = _run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(path)])
    streams: dict[str, dict[str, object]] = {}
    for stream in json.loads(output)["streams"]:
        streams.setdefault(stream["codec_type"], stream)
    return streams


def extract_audio(media: Path, target: Path) -> None:
    # first_pts=0 pads a late audio track so that it stays in sync with the video.
    ffmpeg("-i", media, "-vn", "-ac", "2", "-ar", "44100",
           "-af", "aresample=async=1:first_pts=0", target)  # fmt: skip


def encode_audio(wav: Path, target: Path) -> None:
    ffmpeg("-i", wav, *AAC, target)


def extract_video(media: Path, target: Path) -> bool:
    """Write a mute H.264 video. Returns False when the source has no video."""
    video = probe(media).get("video")
    if video is None:
        return False
    if video["codec_name"] == "h264" and int(str(video["height"])) <= 720:
        codec = ["-c:v", "copy"]
    else:
        codec = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
                 "-vf", "scale=-2:'min(720,ih)'"]  # fmt: skip
    ffmpeg("-i", media, "-map", "0:v:0", "-an", *codec, "-movflags", "+faststart", target)
    return True


def convert_cover(image: Path, target: Path) -> None:
    ffmpeg("-i", image, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", target)
