/** Bridge to the native audio engine written in Rust. */
import { Channel, type InvokeArgs, invoke } from "@tauri-apps/api/core";
import type { SongPackage } from "../api/types";

export interface InputDevice {
  id: string;
  name: string;
  channels: number;
  isDefault: boolean;
}

export interface Microphone {
  deviceId: string;
  channel: number;
}

export type Difficulty = "easy" | "normal" | "hard";

export interface GameSetup {
  players: number;
  difficulty: Difficulty;
  /** Set when the players share one microphone and take turns. */
  linesPerTurn: number | null;
  /** Semitones each player is sharp by, by player index. */
  pitchOffsets: number[];
}

export interface MicrophoneState {
  level: number;
  midi: number | null;
  onPitch: boolean;
}

export interface EngineUpdate {
  microphones: MicrophoneState[];
  scores: number[];
  error: string | null;
}

export interface PlayerResult {
  score: number;
  accuracy: number;
  bestLine: number | null;
}

type OnUpdate = (update: EngineUpdate) => void;

function channelFor(onUpdate: OnUpdate): Channel<EngineUpdate> {
  const channel = new Channel<EngineUpdate>();
  channel.onmessage = onUpdate;
  return channel;
}

let lastCommand: Promise<unknown> = Promise.resolve();

/**
 * Runs the commands that open or close microphones strictly in order. The native side executes
 * them in parallel, so a screen closing its capture could otherwise close that of the next one.
 */
function inOrder<T>(command: string, args?: InvokeArgs): Promise<T> {
  const result = lastCommand.then(() => invoke<T>(command, args));
  lastCommand = result.catch(() => {});
  return result;
}

/**
 * On Android the web view is what asks for the microphone permission. Other systems ask by
 * themselves when the native engine opens the device.
 */
export async function requestMicrophonePermission(): Promise<boolean> {
  if (!/Android/i.test(navigator.userAgent)) return true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return true;
  } catch {
    return false;
  }
}

export const listInputs = () => invoke<InputDevice[]>("list_inputs");

export const startMonitor = (microphones: Microphone[], onUpdate: OnUpdate) =>
  inOrder<void>("start_monitor", { microphones, updates: channelFor(onUpdate) });

/** Returns who sings each line in turns mode; null for lines without notes. */
export const startSession = (
  song: SongPackage,
  setup: GameSetup,
  microphones: Microphone[],
  latencyMs: number,
  onUpdate: OnUpdate,
) =>
  inOrder<(number | null)[]>("start_session", {
    song,
    setup,
    microphones,
    latencyMs,
    updates: channelFor(onUpdate),
  });

/** `guideMs` is the position of the guide vocal, recorded for the replay only. */
export const syncClock = (positionMs: number, guideMs: number | null, playing: boolean) =>
  invoke<void>("sync_clock", { positionMs, guideMs, playing });

/** What the native side cannot know about the session, saved with its replay. */
export interface ReplayMeta {
  song: SongPackage;
  names: string[];
  latencyMs: number;
}

/** Closes the microphones, saves the replay and returns the scores. */
export const finishSession = (meta: ReplayMeta) =>
  inOrder<PlayerResult[]>("finish_session", { meta });

export const listReplays = () => invoke<ReplaySummary[]>("list_replays");

/** Where phones reach this computer, and the code they must send to be let in. */
export interface RemoteHost {
  addresses: string[];
  port: number;
  code: string;
}

/** Starts accepting phones that want to be microphones. Safe to call more than once. */
export const remoteHostStart = () => invoke<RemoteHost>("remote_host_start");

/** Makes this phone send its microphone to the desktop at `address`. */
export const startRelay = (
  address: string,
  code: string,
  name: string,
  microphone: Microphone,
  onUpdate: OnUpdate,
) =>
  inOrder<void>("start_relay", { address, code, name, microphone, updates: channelFor(onUpdate) });

/** Returns the replay document as JSON text. */
export const loadReplay = (id: string) => invoke<string>("load_replay", { id });

export interface ReplaySummary {
  id: string;
  createdAt: number;
  title: string;
  artist: string;
  players: string[];
  scores: number[];
}

export const startCalibration = (microphone: Microphone, onUpdate: OnUpdate) =>
  inOrder<void>("start_calibration", { microphone, updates: channelFor(onUpdate) });

/** Returns the measured latency, or null if the beeps were not heard. */
export const finishCalibration = (beepsMs: number[]) =>
  inOrder<number | null>("finish_calibration", { beepsMs });

/** Collects the pitch of what is sung, without correction, to measure the singer's offset. */
export const startPitchCalibration = (microphone: Microphone, onUpdate: OnUpdate) =>
  inOrder<void>("start_pitch_calibration", { microphone, updates: channelFor(onUpdate) });

/** Returns how many semitones sharp the singer was, or null if too little was sung. */
export const finishPitchCalibration = (targetMidi: number) =>
  inOrder<number | null>("finish_pitch_calibration", { targetMidi });

export const stopCapture = () => inOrder<void>("stop_capture");
