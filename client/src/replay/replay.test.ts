import { describe, expect, it } from "vitest";
import type { SongPackage } from "../api/types";
import { diagnose, median, parseReplay, playerOf, type ReplayDocument } from "./replay";

const song: SongPackage = {
  schemaVersion: 1,
  id: "abcdefghijk",
  title: "Test",
  artist: "Artist",
  durationMs: 10000,
  lyricsSource: "whisper",
  lines: [
    {
      startMs: 1000,
      endMs: 2000,
      text: "one",
      words: [],
      notes: [{ startMs: 1000, endMs: 1500, midi: 60, wordIndex: 0 }],
    },
  ],
};

function replayWith(overrides: Partial<ReplayDocument>): ReplayDocument {
  return {
    format: "selfstar-replay",
    version: 1,
    id: "1-abcdefghijk",
    createdAt: 1,
    appVersion: "0.2.0",
    song,
    game: {
      names: ["Ana"],
      setup: {
        players: 1,
        difficulty: "normal",
        linesPerTurn: null,
        pitchOffsets: [],
      },
    },
    latencyMs: 0,
    singers: [0],
    results: [],
    frames: [],
    clocks: [],
    ...overrides,
  };
}

function frame(positionMs: number, onPitch: boolean) {
  return {
    positionMs,
    microphone: 0,
    level: 0.1,
    midi: onPitch ? 60 : 62,
    onPitch,
    line: 0,
    note: 0,
  };
}

describe("parseReplay", () => {
  it("accepts a replay of the current version", () => {
    const text = JSON.stringify(replayWith({}));
    expect(parseReplay(text).id).toBe("1-abcdefghijk");
  });

  it("refuses other formats and versions instead of misreading them", () => {
    expect(() => parseReplay(JSON.stringify({ format: "video", version: 1 }))).toThrow();
    expect(() => parseReplay(JSON.stringify(replayWith({ version: 2 })))).toThrow(/version 2/);
  });
});

describe("diagnose", () => {
  it("measures how late the first sample on pitch comes after a note starts", () => {
    const replay = replayWith({
      frames: [frame(1000, false), frame(1120, true), frame(1200, true)],
    });
    const ana = diagnose(replay).players[0];
    expect(ana).toBeDefined();
    expect(ana?.onsetLagMs).toBe(120);
    expect(ana?.notesHit).toBe(1);
    expect(ana?.onPitchShare).toBeCloseTo(2 / 3);
  });

  it("reports no onset for a note that was never hit", () => {
    const replay = replayWith({ frames: [frame(1100, false)] });
    const ana = diagnose(replay).players[0];
    expect(ana).toBeDefined();
    expect(ana?.onsetLagMs).toBeNull();
    expect(ana?.onPitchShare).toBe(0);
  });

  it("measures the drift between the guide and the music while playing", () => {
    const replay = replayWith({
      clocks: [
        { wallMs: 0, musicMs: 1000, guideMs: 1010, playing: true },
        { wallMs: 250, musicMs: 1250, guideMs: 1290, playing: true },
        { wallMs: 300, musicMs: 1300, guideMs: 1000, playing: false },
      ],
    });
    const { drift } = diagnose(replay);
    expect(drift.samples).toBe(2);
    expect(drift.medianMs).toBe(25);
    expect(drift.maxAbsMs).toBe(40);
  });
});

describe("playerOf", () => {
  it("takes the microphone as the player when everybody sings", () => {
    const replay = replayWith({
      game: {
        names: ["Ana", "Bo"],
        setup: { players: 2, difficulty: "easy", linesPerTurn: null, pitchOffsets: [] },
      },
    });
    expect(playerOf(replay, { ...frame(0, true), microphone: 1 })).toBe(1);
  });

  it("takes the singer of the line when players take turns", () => {
    const replay = replayWith({
      game: {
        names: ["Ana", "Bo"],
        setup: { players: 2, difficulty: "easy", linesPerTurn: 1, pitchOffsets: [] },
      },
      singers: [1],
    });
    expect(playerOf(replay, frame(0, true))).toBe(1);
    expect(playerOf(replay, { ...frame(0, true), line: null })).toBeNull();
  });
});

describe("median", () => {
  it("averages the two middle values of an even count", () => {
    expect(median([1, 4, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
