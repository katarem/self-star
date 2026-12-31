import { describe, expect, it } from "vitest";
import { sungStrokes } from "./trail";

const NOTES = [{ startMs: 0, endMs: 1000, midi: 60, wordIndex: 0 }];
const sample = (positionMs: number, midi: number, onPitch = false) => ({
  positionMs,
  midi,
  onPitch,
});

describe("sungStrokes", () => {
  it("joins nearby samples into one stroke at the note when on pitch", () => {
    const strokes = sungStrokes(
      [sample(0, 60.4, true), sample(33, 59.7, true), sample(133, 72.1, true)],
      NOTES,
      60,
    );
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.points.map((point) => point.midi)).toEqual([60, 60, 60]);
  });

  it("leaves out stray detections", () => {
    const strokes = sungStrokes(
      [sample(0, 64), sample(33, 64), sample(66, 70), sample(99, 64)],
      NOTES,
      60,
    );
    expect(strokes.map((stroke) => stroke.points.length)).toEqual([2]);
  });

  it("breaks the stroke at a pause", () => {
    const strokes = sungStrokes(
      [sample(0, 64), sample(33, 64), sample(400, 64), sample(433, 64)],
      NOTES,
      60,
    );
    expect(strokes).toHaveLength(2);
  });
});
