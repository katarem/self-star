"""HTTP API."""

import asyncio
import hmac
import logging
import shutil
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, NoReturn

from fastapi import APIRouter, Depends, FastAPI, Query, Request, Response
from fastapi.exceptions import HTTPException, RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

from selfstar.config import Settings
from selfstar.events import SongEvents
from selfstar.models import (
    FINAL_STATUSES,
    Health,
    ImportRequest,
    SearchResult,
    Song,
    SongStatus,
    VideoId,
)
from selfstar.pipeline.base import PipelineError, SongProcessor, VideoSearch
from selfstar.storage import SongRepository
from selfstar.worker import Worker

log = logging.getLogger(__name__)

MEDIA_TYPES = {
    "instrumental.m4a": "audio/mp4",
    "vocals.m4a": "audio/mp4",
    "video.mp4": "video/mp4",
    "cover.jpg": "image/jpeg",
}
SSE_KEEPALIVE_S = 15


def fail(status: int, code: str, message: str) -> NoReturn:
    raise HTTPException(status, {"code": code, "message": message})


def create_app(
    settings: Settings, processor: SongProcessor, search: VideoSearch, device: str
) -> FastAPI:
    repository = SongRepository(settings.database)
    events = SongEvents()
    worker = Worker(settings, repository, events, processor)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        events.bind(asyncio.get_running_loop())
        worker.start()
        yield
        worker.stop()

    def check_token(candidate: str | None) -> None:
        expected = settings.access_token
        if expected and not hmac.compare_digest((candidate or "").encode(), expected.encode()):
            fail(401, "unauthorized", "A valid access token is required")

    def bearer(request: Request) -> str | None:
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        return token if scheme.lower() == "bearer" else None

    def require_header(request: Request) -> None:
        check_token(bearer(request))

    def require_header_or_query(request: Request, token: str | None = None) -> None:
        # EventSource and media elements cannot send headers.
        check_token(bearer(request) or token)

    def existing(song_id: VideoId) -> Song:
        return repository.get(song_id) or fail(404, "song_not_found", "Song not found")

    ExistingSong = Annotated[Song, Depends(existing)]

    app = FastAPI(title="SelfStar", version=settings.version, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, error: RequestValidationError) -> JSONResponse:
        first = error.errors()[0]
        location = ".".join(str(part) for part in first["loc"])
        detail = {"code": "invalid_request", "message": f"{location}: {first['msg']}"}
        return JSONResponse({"detail": detail}, 422)

    @app.get("/api/health")
    def health() -> Health:
        return Health(
            version=settings.version, device=device, auth_required=bool(settings.access_token)
        )

    api = APIRouter(prefix="/api", dependencies=[Depends(require_header)])
    streams = APIRouter(prefix="/api", dependencies=[Depends(require_header_or_query)])

    @api.get("/search")
    def search_videos(
        q: Annotated[str, Query(min_length=1, max_length=200)],
        limit: Annotated[int, Query(ge=1, le=30)] = 10,
    ) -> list[SearchResult]:
        try:
            results = search.search(q, limit)
        except PipelineError as error:
            fail(502, "youtube_unavailable", str(error))
        known = repository.existing_ids([result.video_id for result in results])
        for result in results:
            result.song_id = result.video_id if result.video_id in known else None
        return results

    @api.post("/songs", status_code=202)
    def import_song(body: ImportRequest, response: Response) -> Song:
        if repository.add(body.video_id, body.title, body.artist):
            worker.enqueue(body.video_id)
        else:
            response.status_code = 200
        return existing(body.video_id)

    @api.get("/songs")
    def list_songs(q: Annotated[str, Query(max_length=200)] = "") -> list[Song]:
        return repository.find(q.strip())

    @api.get("/songs/{song_id}")
    def get_song(song: ExistingSong) -> Song:
        return song

    @api.post("/songs/{song_id}/retry", status_code=202)
    def retry_song(song: ExistingSong) -> Song:
        if not repository.transition(song.id, SongStatus.FAILED, SongStatus.QUEUED):
            fail(409, "not_failed", "Only failed songs can be retried")
        worker.enqueue(song.id)
        return existing(song.id)

    @api.delete("/songs/{song_id}", status_code=204)
    def delete_song(song: ExistingSong) -> None:
        if not repository.delete_idle(song.id):
            fail(409, "song_busy", "The song is being processed")
        shutil.rmtree(settings.songs_dir / song.id, ignore_errors=True)

    @api.get("/songs/{song_id}/song.json")
    def get_package(song: ExistingSong) -> FileResponse:
        if song.status != SongStatus.READY:
            fail(409, "not_ready", "The song is not ready yet")
        return FileResponse(settings.songs_dir / song.id / "song.json")

    @streams.get("/songs/{song_id}/media/{name}")
    def get_media(song: ExistingSong, name: str) -> FileResponse:
        path = settings.songs_dir / song.id / name
        if name not in MEDIA_TYPES or not path.is_file():
            fail(404, "media_not_found", "Media file not found")
        return FileResponse(path, media_type=MEDIA_TYPES[name])

    @streams.get("/songs/{song_id}/events")
    async def song_events(song: ExistingSong) -> StreamingResponse:
        async def stream() -> AsyncIterator[str]:
            with events.subscribe(song.id) as updates:
                # Read again after subscribing so that no update falls in between.
                current = repository.get(song.id)
                while current:
                    yield f"event: status\ndata: {current.model_dump_json(by_alias=True)}\n\n"
                    if current.status in FINAL_STATUSES:
                        return
                    while True:
                        try:
                            current = await asyncio.wait_for(updates.get(), SSE_KEEPALIVE_S)
                            break
                        except TimeoutError:
                            yield ": keep-alive\n\n"

        return StreamingResponse(
            stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
        )

    app.include_router(api)
    app.include_router(streams)
    return app
