import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorMessage } from "../components/ErrorMessage";
import { Header } from "../components/Header";
import { listReplays, loadReplay, type ReplaySummary } from "../engine/engine";
import { PLAYER_COLORS } from "../playback/NoteLanes";
import { diagnose, parseReplay, playerOf, type ReplayDocument } from "../replay/replay";

interface ListProps {
  onOpen: (id: string) => void;
  onBack: () => void;
}

/** The replays saved on this machine, most recent first. */
export function ReplaysScreen({ onOpen, onBack }: ListProps) {
  const { t, i18n } = useTranslation();
  const [replays, setReplays] = useState<ReplaySummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    listReplays()
      .then(setReplays)
      .catch((cause: unknown) => setError(cause));
  }, []);

  return (
    <main className="screen">
      <Header title={t("replay.title")} onBack={onBack} />
      <ErrorMessage error={error} />
      {replays?.length === 0 && <p className="muted">{t("replay.empty")}</p>}
      <ul className="replay-list">
        {replays?.map((replay) => (
          <li key={replay.id}>
            <button type="button" onClick={() => onOpen(replay.id)}>
              <strong>{replay.title || replay.id}</strong>
              <span className="muted">
                {[replay.artist, new Date(replay.createdAt).toLocaleString(i18n.language)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="muted">
                {replay.players
                  .map(
                    (name, index) =>
                      `${name} ${replay.scores[index]?.toLocaleString(i18n.language) ?? ""}`,
                  )
                  .join(" · ")}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

interface ViewerProps {
  id: string;
  onBack: () => void;
}

/** Plays back a session as pitch over time, with the scores and the timing diagnosis. */
export function ReplayViewer({ id, onBack }: ViewerProps) {
  const { t } = useTranslation();
  const [replay, setReplay] = useState<ReplayDocument | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [position, setPosition] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    loadReplay(id)
      .then((text) => setReplay(parseReplay(text)))
      .catch((cause: unknown) => setError(cause));
  }, [id]);

  const diagnosis = useMemo(() => (replay ? diagnose(replay) : null), [replay]);
  const lengthMs = replay?.song.durationMs ?? 1;

  useEffect(() => {
    const element = canvas.current;
    if (!replay || !element) return;
    drawPitch(element, replay, position, lengthMs);
  }, [replay, position, lengthMs]);

  if (error) return <ErrorMessage error={error} />;
  if (!replay || !diagnosis) return <p className="muted">{t("replay.loading")}</p>;

  const names = replay.game.names;
  return (
    <main className="screen">
      <Header title={replay.song.title} onBack={onBack} />
      <p className="muted">
        {[replay.song.artist, new Date(replay.createdAt).toLocaleString()]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <canvas ref={canvas} className="replay-pitch" width={960} height={260} />
      <input
        type="range"
        min={0}
        max={lengthMs}
        step={10}
        value={position}
        aria-label={t("replay.position")}
        onChange={(event) => setPosition(Number(event.target.value))}
      />
      <p className="muted">{t("replay.legend")}</p>
      <ol className="ranking">
        {diagnosis.players.map((player) => {
          const result = replay.results[player.player];
          return (
            <li key={player.player} style={{ borderColor: PLAYER_COLORS[player.player] }}>
              <span className="ranking-name">{names[player.player] ?? ""}</span>
              <strong>{result?.score.toLocaleString() ?? "–"}</strong>
              <span className="muted">
                {t("replay.onsetLag", { ms: formatMs(player.onsetLagMs) })}
              </span>
              <span className="muted">
                {t("replay.hits", { hit: player.notesHit })}
                {player.onPitchShare === null
                  ? ""
                  : ` · ${t("results.accuracy", { percent: Math.round(player.onPitchShare * 100) })}`}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="muted">
        {t("replay.drift", {
          median: formatMs(diagnosis.drift.medianMs),
          max: formatMs(diagnosis.drift.maxAbsMs),
        })}
      </p>
      <p className="muted">{t("replay.latency", { ms: Math.round(replay.latencyMs) })}</p>
    </main>
  );
}

function formatMs(value: number | null): string {
  if (value === null) return "–";
  return `${value >= 0 ? "+" : ""}${Math.round(value)} ms`;
}

/** Draws the target notes as bars and the sung pitch as dots, with a cursor at the position. */
function drawPitch(
  element: HTMLCanvasElement,
  replay: ReplayDocument,
  position: number,
  lengthMs: number,
): void {
  const context = element.getContext("2d");
  if (!context) return;
  const { width, height } = element;
  const notes = replay.song.lines.flatMap((line) => line.notes);
  const midis = notes.map((note) => note.midi);
  const low = Math.min(...midis, 48) - 3;
  const high = Math.max(...midis, 72) + 3;
  const x = (ms: number) => (ms / lengthMs) * width;
  const y = (midi: number) => height - ((midi - low) / (high - low)) * height;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "rgba(255, 255, 255, 0.18)";
  for (const note of notes) {
    context.fillRect(
      x(note.startMs),
      y(note.midi) - 3,
      Math.max(2, x(note.endMs) - x(note.startMs)),
      6,
    );
  }
  for (const frame of replay.frames) {
    if (frame.midi === null) continue;
    const player = playerOf(replay, frame);
    if (player === null) continue;
    context.fillStyle = frame.onPitch
      ? (PLAYER_COLORS[player] ?? "#fff")
      : "rgba(255, 80, 80, 0.7)";
    context.fillRect(x(frame.positionMs), y(frame.midi) - 1.5, 2, 3);
  }
  context.fillStyle = "#fff";
  context.fillRect(x(position), 0, 1.5, height);
}
