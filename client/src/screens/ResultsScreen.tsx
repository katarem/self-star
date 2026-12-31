import { useTranslation } from "react-i18next";
import type { Line, Song } from "../api/types";
import type { PlayerResult } from "../engine/engine";
import type { Game } from "../navigation";
import { PLAYER_COLORS } from "../playback/NoteLanes";

interface Props {
  song: Song;
  game: Game;
  results: PlayerResult[];
  lines: Line[];
  onAgain: () => void;
  onLibrary: () => void;
}

const RANKS = [
  { from: 8500, key: "star" },
  { from: 7000, key: "great" },
  { from: 5000, key: "good" },
  { from: 2500, key: "fair" },
  { from: 0, key: "low" },
] as const;

export function ResultsScreen({ song, game, results, lines, onAgain, onLibrary }: Props) {
  const { t, i18n } = useTranslation();
  const ranking = results
    .map((result, player) => ({ ...result, player, name: game.names[player] ?? "" }))
    .sort((a, b) => b.score - a.score);
  const [first, second] = ranking;
  const headline =
    !first || !second
      ? t("results.title")
      : first.score === second.score
        ? t("results.tie")
        : t("results.winner", { name: first.name });

  return (
    <main className="screen narrow results-screen">
      <h1>{headline}</h1>
      <p className="muted">{[song.artist, song.title].filter(Boolean).join(" · ")}</p>
      <ol className="ranking">
        {ranking.map(({ player, name, score, accuracy, bestLine }) => {
          const rank = RANKS.find(({ from }) => score >= from)?.key ?? "low";
          const best = bestLine === null ? undefined : lines[bestLine]?.text;
          return (
            <li key={player} style={{ borderColor: PLAYER_COLORS[player] }}>
              <span className="ranking-name">{name}</span>
              <strong style={{ color: PLAYER_COLORS[player] }}>
                {score.toLocaleString(i18n.language, { useGrouping: true })}
              </strong>
              <span>{t(`results.rank.${rank}`)}</span>
              <span className="muted">
                {t("results.accuracy", { percent: Math.round(accuracy * 100) })}
              </span>
              {best && <span className="muted wide">{t("results.bestLine", { text: best })}</span>}
            </li>
          );
        })}
      </ol>
      <div className="row">
        <button type="button" className="primary" onClick={onAgain}>
          {t("results.again")}
        </button>
        <button type="button" onClick={onLibrary}>
          {t("results.library")}
        </button>
      </div>
    </main>
  );
}
