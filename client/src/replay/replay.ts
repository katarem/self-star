import type { SongPackage } from "../api/types";
import type { GameSetup, PlayerResult } from "../engine/engine";

/** Bumped together with `VERSION` in the native replay writer. */
export const REPLAY_VERSION = 1;

/** One microphone sample, as recorded by the native engine. */
export interface ReplayFrame {
  positionMs: number;
  microphone: number;
  level: number;
  midi: number | null;
  onPitch: boolean;
  line: number | null;
  note: number | null;
}

/** One clock update, with the positions of the music and of the guide vocal. */
export interface ReplayClock {
  wallMs: number;
  musicMs: number;
  guideMs: number | null;
  playing: boolean;
}

export interface ReplayDocument {
  format: "selfstar-replay";
  version: number;
  id: string;
  createdAt: number;
  appVersion: string;
  song: SongPackage;
  game: { names: string[]; setup: GameSetup };
  latencyMs: number;
  singers: (number | null)[];
  results: PlayerResult[];
  frames: ReplayFrame[];
  clocks: ReplayClock[];
}

/** Checks the parts of a replay that the readers depend on. */
export function parseReplay(text: string): ReplayDocument {
  const document: unknown = JSON.parse(text);
  if (!isRecord(document)) throw new Error("the replay is not a JSON object");
  if (document.format !== "selfstar-replay") throw new Error("not a SelfStar replay");
  if (document.version !== REPLAY_VERSION) {
    throw new Error(`replay version ${String(document.version)} is not supported`);
  }
  if (!Array.isArray(document.frames) || !Array.isArray(document.clocks)) {
    throw new Error("the replay has no recording");
  }
  return document as unknown as ReplayDocument;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Player that sings a sample: by microphone, or by the line's singer when taking turns. */
export function playerOf(replay: ReplayDocument, frame: ReplayFrame): number | null {
  if (replay.game.setup.linesPerTurn === null) {
    return frame.microphone < replay.game.setup.players ? frame.microphone : null;
  }
  return frame.line === null ? null : (replay.singers[frame.line] ?? null);
}

export interface PlayerDiagnosis {
  player: number;
  /** Median delay between a note's start and the first sample on pitch for it, in ms. */
  onsetLagMs: number | null;
  /** Notes that got at least one sample on pitch. */
  notesHit: number;
  /** Share of the samples taken inside this player's notes that were on pitch, from 0 to 1. */
  onPitchShare: number | null;
}

export interface DriftDiagnosis {
  /** Median of guide position minus music position while playing, in ms. */
  medianMs: number | null;
  /** Largest gap between the two, in ms. */
  maxAbsMs: number | null;
  samples: number;
}

export interface Diagnosis {
  players: PlayerDiagnosis[];
  drift: DriftDiagnosis;
}

/**
 * Turns the raw recording into the numbers that tell whether the scoring is late, early or
 * simply misses notes. A positive onset lag means the singer is on pitch after the note started.
 */
export function diagnose(replay: ReplayDocument): Diagnosis {
  const players = replay.game.setup.players;
  const firstOnPitch = new Map<string, number>();
  const samplesInNotes = Array.from({ length: players }, () => ({ total: 0, onPitch: 0 }));

  for (const frame of replay.frames) {
    const player = playerOf(replay, frame);
    if (player === null || frame.line === null || frame.note === null) continue;
    const counts = samplesInNotes[player];
    if (!counts) continue;
    counts.total += 1;
    if (!frame.onPitch) continue;
    counts.onPitch += 1;
    const key = `${player}:${frame.line}:${frame.note}`;
    const earliest = firstOnPitch.get(key);
    if (earliest === undefined || frame.positionMs < earliest) {
      firstOnPitch.set(key, frame.positionMs);
    }
  }

  const lagsByPlayer = Array.from({ length: players }, (): number[] => []);
  replay.song.lines.forEach((line, lineIndex) => {
    line.notes.forEach((note, noteIndex) => {
      for (let player = 0; player < players; player++) {
        const first = firstOnPitch.get(`${player}:${lineIndex}:${noteIndex}`);
        if (first !== undefined) lagsByPlayer[player]?.push(first - note.startMs);
      }
    });
  });

  return {
    players: lagsByPlayer.map((lags, player) => {
      const { total, onPitch } = samplesInNotes[player] ?? { total: 0, onPitch: 0 };
      return {
        player,
        onsetLagMs: median(lags),
        notesHit: lags.length,
        onPitchShare: total === 0 ? null : onPitch / total,
      };
    }),
    drift: driftOf(replay),
  };
}

function driftOf(replay: ReplayDocument): DriftDiagnosis {
  const gaps = replay.clocks
    .filter((clock) => clock.playing && clock.guideMs !== null)
    .map((clock) => (clock.guideMs ?? 0) - clock.musicMs);
  return {
    medianMs: median(gaps),
    maxAbsMs: gaps.length === 0 ? null : Math.max(...gaps.map(Math.abs)),
    samples: gaps.length,
  };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle];
  const lower = sorted[middle - 1];
  if (upper === undefined) return null;
  if (sorted.length % 2 === 1 || lower === undefined) return upper;
  return (lower + upper) / 2;
}
