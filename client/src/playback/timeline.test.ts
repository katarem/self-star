import { describe, expect, it } from "vitest";
import type { Line } from "../api/types";
import { countdownAt, foldOctave, lineIndexAt, wordProgress } from "./timeline";

const line = (startMs: number, endMs: number): Line => ({
  startMs,
  endMs,
  text: "la",
  words: [{ startMs, endMs, text: "la" }],
  notes: [],
});
const LINES = [line(10_000, 12_000), line(13_000, 15_000), line(30_000, 32_000)];

describe("lineIndexAt", () => {
  it.each([
    [0, -1],
    [7499, -1],
    [7500, 0],
    [12_499, 0],
    [12_500, 1],
    [27_499, 1],
    [27_500, 2],
    [99_000, 2],
  ])("at %i ms shows line %i", (positionMs, expected) => {
    expect(lineIndexAt(LINES, positionMs)).toBe(expected);
  });

  it("handles songs without lyrics", () => {
    expect(lineIndexAt([], 1000)).toBe(-1);
  });
});

it("fills a word while it is sung", () => {
  const word = { startMs: 1000, endMs: 2000, text: "la" };
  expect([500, 1500, 2500].map((ms) => wordProgress(word, ms))).toEqual([0, 0.5, 1]);
});

it("counts down only after a long pause", () => {
  expect(countdownAt(LINES, 0, 6000)).toBeNull();
  expect(countdownAt(LINES, 0, 7500)).toBe(3);
  expect(countdownAt(LINES, 0, 10_000)).toBeNull();
  expect(countdownAt(LINES, 1, 12_800)).toBeNull();
  expect(countdownAt(LINES, 2, 29_500)).toBe(1);
});

it("draws a sung pitch in the octave of its target", () => {
  expect(foldOctave(48, 60)).toBe(60);
  expect(foldOctave(73, 60)).toBe(61);
  expect(foldOctave(62, 60)).toBe(62);
});
