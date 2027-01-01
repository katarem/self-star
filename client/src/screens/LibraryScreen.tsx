import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client";
import type { Song } from "../api/types";
import { ErrorMessage } from "../components/ErrorMessage";
import { Header } from "../components/Header";
import { Icon } from "../components/Icon";
import { UpdatePanel } from "../components/UpdatePanel";

interface Props {
  api: ApiClient;
  onSing: (song: Song) => void;
  onCreate: () => void;
  onSettings: () => void;
  onReplays: () => void;
}

const isPending = (song: Song) => song.status !== "ready" && song.status !== "failed";

/** The server works on one song at a time: the one that is not merely queued, or the oldest. */
export function songInProgress(songs: Song[]): Song | undefined {
  const pending = songs.filter(isPending);
  return pending.find((song) => song.status !== "queued") ?? pending.at(-1);
}

export function LibraryScreen({ api, onSing, onCreate, onSettings, onReplays }: Props) {
  const { t } = useTranslation();
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [removing, setRemoving] = useState<Song | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSongs(await api.songs());
      setError(null);
    } catch (cause) {
      setError(cause);
    }
  }, [api]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Watching a single song keeps one connection open however long the queue is.
  const watchedId = songs ? songInProgress(songs)?.id : undefined;
  useEffect(() => {
    if (!watchedId) return;
    return api.watch(watchedId, (updated) => {
      if (isPending(updated)) {
        setSongs((all) => all?.map((song) => (song.id === updated.id ? updated : song)) ?? null);
      } else {
        refresh();
      }
    });
  }, [api, watchedId, refresh]);

  const run = async (action: Promise<unknown>) => {
    try {
      await action;
      await refresh();
    } catch (cause) {
      setError(cause);
    }
  };

  const needle = query.trim().toLowerCase();
  const visible = songs?.filter((song) =>
    `${song.artist} ${song.title}`.toLowerCase().includes(needle),
  );

  return (
    <main className="screen">
      <Header title={t("library.title")}>
        <button type="button" className="primary" onClick={onCreate}>
          <Icon name="plus" />
          {t("library.create")}
        </button>
        <button type="button" onClick={onReplays}>
          {t("library.replays")}
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={onSettings}
          aria-label={t("library.settings")}
        >
          <Icon name="settings" />
        </button>
      </Header>

      <UpdatePanel automatic />
      {error !== null && (
        <div className="row">
          <ErrorMessage error={error} />
          <button type="button" onClick={refresh}>
            {t("common.retry")}
          </button>
        </div>
      )}
      {songs === null && error === null && <p className="muted">{t("common.loading")}</p>}
      {songs?.length === 0 && (
        <section className="empty">
          <h2>{t("library.empty")}</h2>
          <p className="muted">{t("library.emptyHint")}</p>
        </section>
      )}
      {songs && songs.length > 0 && (
        <input
          type="search"
          className="filter"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("library.filter")}
          aria-label={t("library.filter")}
        />
      )}
      {songs && songs.length > 0 && visible?.length === 0 && (
        <p className="muted">{t("library.noMatches", { query })}</p>
      )}

      <ul className="songs">
        {visible?.map((song) => (
          <SongCard
            key={song.id}
            song={song}
            cover={song.status === "ready" ? api.mediaUrl(song.id, "cover.jpg") : null}
            onSing={() => onSing(song)}
            onRetry={() => run(api.retry(song.id))}
            onRemove={() => setRemoving(song)}
          />
        ))}
      </ul>

      {removing && (
        <div className="overlay">
          <div className="panel stack" role="alertdialog" aria-labelledby="confirm-remove">
            <p id="confirm-remove">{t("library.confirmRemove", { title: removing.title })}</p>
            <div className="row end">
              <button type="button" onClick={() => setRemoving(null)}>
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setRemoving(null);
                  run(api.remove(removing.id));
                }}
              >
                {t("common.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

interface SongCardProps {
  song: Song;
  cover: string | null;
  onSing: () => void;
  onRetry: () => void;
  onRemove: () => void;
}

function SongCard({ song, cover, onSing, onRetry, onRemove }: SongCardProps) {
  const { t } = useTranslation();
  const ready = song.status === "ready";
  const busy = isPending(song) && song.status !== "queued";
  return (
    <li className="song">
      <button
        type="button"
        className="song-main"
        disabled={!ready}
        onClick={onSing}
        aria-label={ready ? t("library.sing", { title: song.title }) : undefined}
      >
        <span className="cover" style={cover ? { backgroundImage: `url("${cover}")` } : undefined}>
          {isPending(song) && (
            <span className="cover-progress" style={{ width: `${song.progress * 100}%` }} />
          )}
        </span>
        <span className="song-title">{song.title || song.id}</span>
        <span className="muted">{ready ? song.artist : t(`status.${song.status}`)}</span>
      </button>
      {song.status === "failed" && (
        <div className="song-failure">
          <small className="muted">{song.error}</small>
          <button type="button" onClick={onRetry}>
            {t("common.retry")}
          </button>
        </div>
      )}
      {!busy && (
        <button
          type="button"
          className="icon-button song-remove"
          onClick={onRemove}
          aria-label={t("library.remove", { title: song.title })}
        >
          <Icon name="trash" />
        </button>
      )}
    </li>
  );
}
