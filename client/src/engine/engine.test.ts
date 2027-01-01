import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, it } from "vitest";
import type { SongPackage } from "../api/types";
import { startMonitor, startSession, stopCapture } from "./engine";

const SETUP = {
  players: 1,
  difficulty: "easy",
  linesPerTurn: null,
  pitchOffsets: [] as number[],
} as const;

it("never lets a slow command overtake the one before it", async () => {
  const finished: string[] = [];
  mockIPC(async (command) => {
    await new Promise((resolve) => setTimeout(resolve, command === "stop_capture" ? 20 : 0));
    finished.push(command);
    if (finished.length === 1) throw new Error("unplugged");
  });
  const results = await Promise.allSettled([
    stopCapture(),
    startSession({} as SongPackage, SETUP, [], 0, () => {}),
    stopCapture(),
    startMonitor([], () => {}),
  ]);
  expect(finished).toEqual(["stop_capture", "start_session", "stop_capture", "start_monitor"]);
  // A failure does not block the commands after it.
  expect(results.map((result) => result.status)).toEqual([
    "rejected",
    "fulfilled",
    "fulfilled",
    "fulfilled",
  ]);
});
