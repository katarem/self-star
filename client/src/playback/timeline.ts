import type { Line, Word } from "../api/types";

/** Longest time a line is shown before it starts. */
const LEAD_MS = 2500;
/** Pauses at least this long get a countdown before the next line. */
const COUNTDOWN_GAP_MS = 5000;
const COUNTDOWN_MS = 3000;

/**
 * Index of the line to show at a position, or -1 before the first one. A line takes over halfway
 * through the pause that precedes it, but never earlier than `LEAD_MS`.
 */
export function lineIndexAt(lines: Line[], positionMs: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (shownFrom(lines, middle) <= positionMs) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

function shownFrom(lines: Line[], index: number): number {
  const start = lines[index]?.startMs ?? 0;
  const previousEnd = lines[index - 1]?.endMs ?? 0;
  return Math.max(start - LEAD_MS, (start + previousEnd) / 2);
}

/** How much of a word has been sung, from 0 to 1. */
export function wordProgress(word: Word, positionMs: number): number {
  const progress = (positionMs - word.startMs) / Math.max(1, word.endMs - word.startMs);
  return Math.min(1, Math.max(0, progress));
}

/** Seconds left until a line that follows a long pause, or null if no countdown applies. */
export function countdownAt(lines: Line[], index: number, positionMs: number): number | null {
  const line = lines[index];
  if (!line || line.startMs - (lines[index - 1]?.endMs ?? 0) < COUNTDOWN_GAP_MS) return null;
  const left = line.startMs - positionMs;
  return left > 0 && left <= COUNTDOWN_MS ? Math.ceil(left / 1000) : null;
}

/** Moves a sung pitch to the octave closest to the reference, as scoring ignores octaves. */
export function foldOctave(midi: number, reference: number): number {
  return midi - 12 * Math.round((midi - reference) / 12);
}
