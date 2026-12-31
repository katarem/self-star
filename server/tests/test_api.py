import dataclasses
import json
import logging
import sqlite3
import time

import pytest

from selfstar.__main__ import RedactToken
from selfstar.models import SongStatus
from selfstar.pipeline.media import probe
from selfstar.storage import SongRepository

from .conftest import VIDEO_ID, fake_stages, wait_until_done

IMPORT = {"videoId": VIDEO_ID, "title": "Tune", "artist": "Band"}


def import_song(client):
    response = client.post("/api/songs", json=IMPORT)
    assert response.status_code == 202
    return wait_until_done(client)


def test_search_flags_songs_already_in_the_library(make_client):
    client = make_client()
    assert client.get("/api/search", params={"q": "tune"}).json()[0]["songId"] is None
    import_song(client)
    assert client.get("/api/search", params={"q": "tune"}).json()[0]["songId"] == VIDEO_ID


def test_search_reports_youtube_failures(make_client, youtube):
    youtube.failure = "blocked"
    response = make_client().get("/api/search", params={"q": "tune"})
    assert response.status_code == 502
    assert response.json()["detail"] == {"code": "youtube_unavailable", "message": "blocked"}


def test_import_produces_a_complete_song(make_client, settings):
    client = make_client()
    song = import_song(client)
    assert song["status"] == "ready"
    assert song["hasLyrics"] and song["hasNotes"]

    package = client.get(f"/api/songs/{VIDEO_ID}/song.json").json()
    assert package["lines"][0]["text"] == "hello world"
    assert package["lines"][0]["notes"][0]["midi"] == 69

    folder = settings.songs_dir / VIDEO_ID
    assert {p.name for p in folder.iterdir()} == {
        "song.json", "video.mp4", "cover.jpg", "vocals.m4a", "instrumental.m4a",
    }  # fmt: skip
    streams = probe(folder / "video.mp4")
    assert "audio" not in streams
    assert streams["video"]["codec_name"] == "h264"
    assert streams["video"]["height"] == 720


def test_the_same_video_is_imported_once(make_client, youtube):
    client = make_client()
    import_song(client)
    response = client.post("/api/songs", json=IMPORT)
    assert response.status_code == 200
    assert response.json()["id"] == VIDEO_ID
    assert youtube.downloads == 1


def test_failed_import_can_be_retried(make_client, youtube):
    client = make_client()
    youtube.failure = "Video unavailable"
    song = import_song(client)
    assert (song["status"], song["error"]) == ("failed", "Video unavailable")

    youtube.failure = None
    assert client.post(f"/api/songs/{VIDEO_ID}/retry").status_code == 202
    assert wait_until_done(client)["status"] == "ready"
    assert client.post(f"/api/songs/{VIDEO_ID}/retry").status_code == 409


def test_worker_survives_when_a_failure_cannot_be_saved(make_client, youtube, monkeypatch):
    client = make_client()
    youtube.failure = "Disk full"
    update = SongRepository.update

    def broken_update(self, song_id, **changes):
        if changes.get("status") == SongStatus.FAILED:
            raise sqlite3.OperationalError("database or disk is full")
        update(self, song_id, **changes)

    monkeypatch.setattr(SongRepository, "update", broken_update)
    client.post("/api/songs", json=IMPORT)
    while youtube.downloads == 0:
        time.sleep(0.01)
    youtube.failure = None
    client.post("/api/songs", json={**IMPORT, "videoId": "another_one"})
    assert wait_until_done(client, "another_one")["status"] == "ready"


def test_instrumental_song_is_ready_without_lyrics(make_client):
    song = import_song(make_client(stages=fake_stages(words=[])))
    assert song["status"] == "ready"
    assert not song["hasLyrics"] and not song["hasNotes"]


def test_library_filters_deletes_and_survives_a_restart(make_client, settings):
    import_song(make_client())
    client = make_client()
    assert [s["id"] for s in client.get("/api/songs", params={"q": "band"}).json()] == [VIDEO_ID]
    assert client.get("/api/songs", params={"q": "other"}).json() == []

    assert client.delete(f"/api/songs/{VIDEO_ID}").status_code == 204
    assert client.get(f"/api/songs/{VIDEO_ID}").status_code == 404
    assert not (settings.songs_dir / VIDEO_ID).exists()


def test_interrupted_song_resumes_on_start(make_client, settings):
    repository = SongRepository(settings.database)
    repository.add(VIDEO_ID, "Tune", "Band")
    repository.update(VIDEO_ID, status=SongStatus.SEPARATING, progress=0.3)
    assert wait_until_done(make_client())["status"] == "ready"


def test_song_being_processed_cannot_be_deleted(settings):
    repository = SongRepository(settings.database)
    repository.add(VIDEO_ID, "Tune", "Band")
    repository.transition(VIDEO_ID, SongStatus.QUEUED, SongStatus.DOWNLOADING)
    assert not repository.delete_idle(VIDEO_ID)


def test_events_stream_until_the_song_is_done(make_client):
    client = make_client()
    client.post("/api/songs", json=IMPORT)
    with client.stream("GET", f"/api/songs/{VIDEO_ID}/events") as response:
        data = [line[6:] for line in response.iter_lines() if line.startswith("data: ")]
    assert json.loads(data[-1])["status"] == "ready"


def test_media_supports_ranges_and_only_known_files(make_client):
    client = make_client()
    import_song(client)
    base = f"/api/songs/{VIDEO_ID}/media"
    partial = client.get(f"{base}/instrumental.m4a", headers={"Range": "bytes=0-99"})
    assert partial.status_code == 206
    assert len(partial.content) == 100
    assert client.get(f"{base}/song.json").status_code == 404
    assert client.get(f"{base}/..%2F..%2F..%2Fselfstar.db").status_code == 404


@pytest.mark.parametrize("video_id", ["short", "https://x.yz", "../../../aa"])
def test_invalid_video_ids_are_rejected(make_client, video_id):
    response = make_client().post("/api/songs", json={"videoId": video_id})
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "invalid_request"


def test_access_token_protects_everything_but_health(make_client, settings):
    client = make_client(dataclasses.replace(settings, access_token="s3cret"))
    auth = {"Authorization": "Bearer s3cret"}
    assert client.get("/api/health").json()["authRequired"] is True
    client.post("/api/songs", json=IMPORT, headers=auth)
    wait_until_done(client, headers=auth)

    song = f"/api/songs/{VIDEO_ID}"
    for path in ("/api/songs", song, f"{song}/song.json"):
        assert client.get(path).status_code == 401
        assert client.get(path, params={"token": "s3cret"}).status_code == 401
        assert client.get(path, headers=auth).status_code == 200
    for path in (f"{song}/events", f"{song}/media/cover.jpg"):
        assert client.get(path).status_code == 401
        assert client.get(path, params={"token": "wrong"}).status_code == 401
        assert client.get(path, params={"token": "s3cret"}).status_code == 200


def test_access_log_hides_the_token():
    record = logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0, "%s %s", ("GET", "/x?a=1&token=s3cret"), None
    )
    RedactToken().filter(record)
    assert record.getMessage() == "GET /x?a=1&token=***"
