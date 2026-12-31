import type { Note } from "../api/types";
import { foldOctave } from "./timeline";

/** Longer silences, such as a breath, end a stroke. Consonants are shorter. */
const MAX_GAP_MS = 150;
/** Bigger jumps than this are not the same held sound. */
const MAX_JUMP = 2;

export interface SungPoint {
  positionMs: number;
  midi: number;
  onPitch: boolean;
}

export interface SungStroke {
  onPitch: boolean;
  /** Where to draw each sample: `midi` is the height on screen, not what was detected. */
  points: { positionMs: number; midi: number }[];
}

/** Joins what was sung into lines, leaving out the stray detections that would show as dots. */
export function sungStrokes(trail: SungPoint[], notes: Note[], center: number): SungStroke[] {
  const strokes: SungStroke[] = [];
  let current: SungStroke | undefined;
  for (const sample of trail) {
    const target = notes.find(
      (note) => sample.positionMs >= note.startMs && sample.positionMs < note.endMs,
    );
    // Hits fill the note itself; misses are drawn where they were sung.
    const midi =
      sample.onPitch && target ? target.midi : foldOctave(sample.midi, target?.midi ?? center);
    const point = { positionMs: sample.positionMs, midi };
    const last = current?.points.at(-1);
    if (
      current &&
      last &&
      current.onPitch === sample.onPitch &&
      sample.positionMs - last.positionMs <= MAX_GAP_MS &&
      Math.abs(midi - last.midi) <= MAX_JUMP
    ) {
      current.points.push(point);
    } else {
      current = { onPitch: sample.onPitch, points: [point] };
      strokes.push(current);
    }
  }
  return strokes.filter((stroke) => stroke.onPitch || stroke.points.length > 1);
}
