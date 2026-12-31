import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client";
import type { SearchResult } from "../api/types";
import { ErrorMessage } from "../components/ErrorMessage";
import { Header } from "../components/Header";

interface Props {
  api: ApiClient;
  onBack: () => void;
}

export function CreateScreen({ api, onBack }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<SearchResult | null>(null);
  const [error, setError] = useState<unknown>(null);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      setResults(await api.search(query.trim()));
    } catch (cause) {
      setError(cause);
    } finally {
      setSearching(false);
    }
  };

  const importSong = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosen) return;
    try {
      await api.importSong(chosen.videoId, chosen.track, chosen.artist);
      onBack();
    } catch (cause) {
      setChosen(null);
      setError(cause);
    }
  };

  return (
    <main className="screen">
      <Header title={t("create.title")} onBack={onBack} />
      <form className="search" onSubmit={search}>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("create.searchExample")}
          aria-label={t("create.search")}
          enterKeyHint="search"
        />
        <button type="submit" className="primary" disabled={searching}>
          {searching ? t("create.searching") : t("create.submit")}
        </button>
      </form>
      <ErrorMessage error={error} />
      {results?.length === 0 && <p className="muted">{t("create.noResults")}</p>}
      <ul className="results">
        {results?.map((result) => (
          <li key={result.videoId}>
            <button
              type="button"
              className="result"
              disabled={result.songId !== null}
              onClick={() => setChosen(result)}
            >
              <img src={result.thumbnailUrl} alt="" loading="lazy" />
              <span className="result-text">
                <span className="result-title">{result.title}</span>
                <span className="muted">
                  {result.songId ? t("create.inLibrary") : result.channel}
                </span>
              </span>
              <span className="muted">{formatDuration(result.durationMs)}</span>
            </button>
          </li>
        ))}
      </ul>

      {chosen && (
        <div className="overlay">
          <form className="panel stack" onSubmit={importSong}>
            <h2>{t("create.confirmTitle")}</h2>
            <p className="muted">{t("create.confirmHint")}</p>
            <label className="field">
              {t("create.track")}
              <input
                value={chosen.track}
                onChange={(event) => setChosen({ ...chosen, track: event.target.value })}
                maxLength={200}
                required
              />
            </label>
            <label className="field">
              {t("create.artist")}
              <input
                value={chosen.artist}
                onChange={(event) => setChosen({ ...chosen, artist: event.target.value })}
                maxLength={200}
              />
            </label>
            <div className="row end">
              <button type="button" onClick={() => setChosen(null)}>
                {t("common.cancel")}
              </button>
              <button type="submit" className="primary">
                {t("create.import")}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
