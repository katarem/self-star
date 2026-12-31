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
  guideEnabled: boolean;
  elements: KaraokeElements;
  onFinished: (results: PlayerResult[] | null) => void;
}

/** Runs a song: keeps media, lyrics, notes and the native scoring engine in step. */
export function useKaraoke({ song, game, guideEnabled, elements, onFinished }: Options) {
  const [lineIndex, setLineIndex] = useState(-1);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const [singers, setSingers] = useState<(number | null)[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finished = useRef(false);
  const guideWanted = useRef(guideEnabled);
  guideWanted.current = guideEnabled;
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
    const { latencyMs } = loadPreferences();
    let active = true;
    const setup = {
      players: game.names.length,
      difficulty: game.difficulty,
      linesPerTurn: game.linesPerTurn,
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
          midi: microphone.midi,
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

    const sync = () => {
      if (!game) return;
      lastSync = performance.now();
      // A lost update is replaced by the next one.
      syncClock(music.currentTime * 1000, !music.paused).catch(() => {});
    };
    const onFrame = (now: number) => {
      frame = requestAnimationFrame(onFrame);
      const ms = clock.read(now);
      position.current = ms;
      if (elements.video.current) follow(music, elements.video.current);
      if (elements.guide.current) {
        if (guideWanted.current) follow(music, elements.guide.current);
        else if (!elements.guide.current.paused) elements.guide.current.pause();
      }
      if (!music.paused && now - lastSync > SYNC_INTERVAL_MS) sync();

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
    for (const event of events) music.addEventListener(event, sync);
    return () => {
      cancelAnimationFrame(frame);
      for (const event of events) music.removeEventListener(event, sync);
    };
  }, [song, game, elements]);

  const finish = useCallback(async () => {
    if (finished.current) return;
    finished.current = true;
    elements.music.current?.pause();
    try {
      onFinished(game ? await finishSession() : null);
    } catch (cause) {
      setError(String(cause));
    }
  }, [game, elements, onFinished]);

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
