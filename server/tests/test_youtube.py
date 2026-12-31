import pytest
from yt_dlp import YoutubeDL

from selfstar.config import Settings
from selfstar.pipeline.base import PipelineError
from selfstar.pipeline.youtube import YouTube, guess_metadata


@pytest.mark.parametrize(
    ("title", "channel", "expected"),
    [
        ("Band - Tune (Official Video)", "BandVEVO", ("Tune", "Band")),
        ("Band \u2013 Tune [Letra] (Remastered 2011)", "x", ("Tune", "Band")),
        ("Tune", "Band - Topic", ("Tune", "Band")),
        ("Band - Tune [H.Q.]", "x", ("Tune", "Band")),
        ("Tune (feat. Friend)", "BandVEVO", ("Tune (feat. Friend)", "Band")),
        ("Band - Tune | Official Audio", "x", ("Tune", "Band")),
        ('Band - "Tune" (Live)', "x", ("Tune (Live)", "Band")),
    ],
)
def test_metadata_is_guessed_from_the_title(title, channel, expected):
    assert guess_metadata(title, channel) == expected


def test_cookies_file_may_be_read_only(tmp_path):
    cookies = tmp_path / "cookies.txt"
    cookies.write_text("# Netscape HTTP Cookie File\n")
    cookies.chmod(0o400)
    youtube = YouTube(Settings(data_dir=tmp_path, cookies_file=cookies))
    with YoutubeDL(youtube._options()) as ydl:
        assert ydl.cookiejar is not None


def test_missing_cookies_file_is_explained(tmp_path):
    youtube = YouTube(Settings(data_dir=tmp_path, cookies_file=tmp_path / "missing.txt"))
    with pytest.raises(PipelineError, match="cookies"):
        youtube.search("tune", 1)
