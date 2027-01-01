/** Settings remembered on this device. */
import type { ServerConfig } from "./api/client";
import type { Difficulty, Microphone } from "./engine/engine";

export interface Preferences {
  server: ServerConfig | null;
  language: "es" | "en" | null;
  latencyMs: number;
  /** Semitones each singer is sharp by, keyed by the singer's name; corrected before scoring. */
  pitchOffsets: Record<string, number>;
  guideVolume: number;
  musicVolume: number;
  playerNames: string[];
  microphones: Microphone[];
  difficulty: Difficulty;
}

const KEY = "selfstar.preferences";
const DEFAULTS: Preferences = {
  server: null,
  language: null,
  latencyMs: 120,
  pitchOffsets: {},
  guideVolume: 0,
  musicVolume: 1,
  playerNames: [],
  microphones: [],
  difficulty: "normal",
};

export function loadPreferences(): Preferences {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    // Unreadable data is worth less than a working app: start again with the defaults.
    return DEFAULTS;
  }
}

export function savePreferences(changes: Partial<Preferences>): Preferences {
  const updated = { ...loadPreferences(), ...changes };
  localStorage.setItem(KEY, JSON.stringify(updated));
  return updated;
}
