import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { SongPackage } from "../api/types";
import {
  finishSession,
  type PlayerResult,
  startSession,
  stopCapture,
  syncClock,
} from "../engine/engine";
import type { Game } from "../navigation";
import { loadPreferences } from "../preferences";
import { follow, MediaClock } from "./clock";
import { NoteLanes } from "./NoteLanes";
import { countdownAt, lineIndexAt, wordProgress } from "./timeline";

const SYNC_INTERVAL_MS = 250;

export interface KaraokeElements {
  music: RefObject<HTMLAudioElement | null>;
  guide: RefObject<HTMLAudioElement | null>;
  video: RefObject<HTMLVideoElement | null>;
  lanes: RefObject<HTMLCanvasElement | null>;
  lyrics: RefObject<HTMLElement | null>;
}

interface Options {
  song: SongPackage | null;
  game: Game | null;
  elements: KaraokeElements;
  onFinished: (results: PlayerResult[] | null) => void;
}

/** Runs a song: keeps media, lyrics, notes and the native scoring engine in step. */
export function useKaraoke({ song, game, elements, onFinished }: Options) {
  const [lineIndex, setLineIndex] = useState(-1);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const [singers, setSingers] = useState<(number | null)[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finished = useRef(false);
  // The frame loop reads these without waiting for a render.
  const singersNow = useRef<(number | null)[]>([]);
  const position = useRef(0);
  const lanes = useRef<NoteLanes | null>(null);

  useEffect(() => {
    if (!song) return;
    finished.current = false;
    if (!game) {
      setReady(true);
      return;
    }
    const { latencyMs, pitchOffsets } = loadPreferences();
    const offsets = game.names.map((name) => pitchOffsets[name.trim()] ?? 0);
    let active = true;
    const setup = {
      players: game.names.length,
      difficulty: game.difficulty,
      linesPerTurn: game.linesPerTurn,
      pitchOffsets: offsets,
    };
    startSession(song, setup, game.microphones, latencyMs, (update) => {
      if (!active) return;
      setScores((old) =>
        old.length === update.scores.length && old.every((score, i) => score === update.scores[i])
          ? old
          : update.scores,
      );
      if (update.error) setError(update.error);
      if (elements.music.current?.paused) return;
      const heardAt = position.current - latencyMs;
      update.microphones.forEach((microphone, index) => {
        if (microphone.midi === null) return;
        const player = game.linesPerTurn
          ? singersNow.current[lineIndexAt(song.lines, heardAt)]
          : index;
        if (player === null || player === undefined) return;
        lanes.current?.addSung(player, {
          positionMs: heardAt,
          midi: microphone.midi - (offsets[player] ?? 0),
          onPitch: microphone.onPitch,
        });
      });
    })
      .then((turns) => {
        if (!active) return;
        singersNow.current = turns;
        setSingers(turns);
        setReady(true);
      })
      .catch((cause) => active && setError(String(cause)));
    return () => {
      active = false;
      setReady(false);
      // Collecting the results already closed the microphones.
      if (!finished.current) stopCapture();
    };
  }, [song, game, elements]);

  useEffect(() => {
    const music = elements.music.current;
    if (!song || !music) return;
    const clock = new MediaClock(music);
    lanes.current = elements.lanes.current && new NoteLanes(elements.lanes.current);
    let frame = 0;
    let shownLine = -1;
    let lastSync = 0;

    const guideMs = (): number | null =>
      elements.guide.current ? elements.guide.current.currentTime * 1000 : null;
    // The native scoring extrapolates from the last update, so it gets the smoothed position:
    // `currentTime` moves in steps in some web views and would make scoring jitter with it.
    const sync = (positionMs: number) => {
      if (!game) return;
      lastSync = performance.now();
      // A lost update is replaced by the next one.
      syncClock(positionMs, guideMs(), !music.paused).catch(() => {});
    };
    const onFrame = (now: number) => {
      frame = requestAnimationFrame(onFrame);
      const ms = clock.read(now);
      position.current = ms;
      if (elements.video.current) follow(music, elements.video.current);
      // The guide also plays while silent: starting it mid-song would need a seek.
      if (elements.guide.current) follow(music, elements.guide.current);
      if (!music.paused && now - lastSync > SYNC_INTERVAL_MS) sync(ms);

      const index = lineIndexAt(song.lines, ms);
      if (index !== shownLine) {
        shownLine = index;
        setLineIndex(index);
      }
      setCountdown(countdownAt(song.lines, Math.max(0, index), ms));
      const line = song.lines[index] ?? null;
      paintWords(elements.lyrics.current, line?.words ?? [], index, ms);
      const singer = singersNow.current[index];
      lanes.current?.draw({
        positionMs: ms,
        lineIndex: index,
        line,
        players: game?.linesPerTurn ? [singer ?? 0] : (game?.names.map((_, i) => i) ?? []),
      });
    };
    frame = requestAnimationFrame(onFrame);
    const events = ["play", "pause", "seeked", "playing", "waiting"] as const;
    // Events fire at the exact moment of the change, so the element's own time is the right one.
    const syncNow = () => sync(music.currentTime * 1000);
    for (const event of events) music.addEventListener(event, syncNow);
    return () => {
      cancelAnimationFrame(frame);
      for (const event of events) music.removeEventListener(event, syncNow);
    };
  }, [song, game, elements]);

  const finish = useCallback(async () => {
    if (finished.current) return;
    finished.current = true;
    elements.music.current?.pause();
    try {
      if (!game || !song) {
        onFinished(null);
        return;
      }
      const { latencyMs } = loadPreferences();
      onFinished(await finishSession({ song, names: game.names, latencyMs }));
    } catch (cause) {
      setError(String(cause));
    }
  }, [song, game, elements, onFinished]);

  return { lineIndex, countdown, scores, singers, ready, error, finish };
}

/** Fills the words by writing a CSS variable, which is far cheaper than rendering per frame. */
function paintWords(
  container: HTMLElement | null,
  words: SongPackage["lines"][number]["words"],
  index: number,
  ms: number,
): void {
  const line = container?.querySelector<HTMLElement>(`[data-line="${index}"]`);
  if (!line) return;
  words.forEach((word, i) => {
    const element = line.children[i];
    if (element instanceof HTMLElement) {
      element.style.setProperty("--sung", `${(wordProgress(word, ms) * 100).toFixed(1)}%`);
    }
  });
}
