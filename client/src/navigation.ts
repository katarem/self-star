import { useCallback, useEffect, useState } from "react";
import type { Song, SongPackage } from "./api/types";
import type { Difficulty, Microphone, PlayerResult } from "./engine/engine";

export interface Game {
  names: string[];
  microphones: Microphone[];
  difficulty: Difficulty;
  linesPerTurn: number | null;
}

export type Screen =
  | { name: "library" }
  | { name: "create" }
  | { name: "settings" }
  | { name: "replays" }
  | { name: "phone-mic" }
  | { name: "replay"; id: string }
  | { name: "setup"; song: Song }
  | { name: "sing"; song: Song; game: Game | null }
  | {
      name: "results";
      song: Song;
      game: Game;
      results: PlayerResult[];
      lines: SongPackage["lines"];
    };

interface Entry {
  screen: Screen;
  /** Entries between this one and the library, where the history starts. */
  depth: number;
}

const LIBRARY: Entry = { screen: { name: "library" }, depth: 0 };

/** Keeps the screen in the browser history so that Android's back gesture works. */
export function useNavigation() {
  const [screen, setScreen] = useState<Screen>(LIBRARY.screen);

  useEffect(() => {
    // A reload starts from the library, whatever the history held.
    window.history.replaceState(LIBRARY, "");
    const onPop = (event: PopStateEvent) => setScreen((event.state ?? LIBRARY).screen);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const open = useCallback((next: Screen) => {
    window.history.pushState({ screen: next, depth: currentDepth() + 1 } satisfies Entry, "");
    setScreen(next);
  }, []);
  /** Opens a screen in place of the current one, which going back will then skip. */
  const replace = useCallback((next: Screen) => {
    window.history.replaceState({ screen: next, depth: currentDepth() } satisfies Entry, "");
    setScreen(next);
  }, []);
  const back = useCallback(() => window.history.back(), []);
  /** Returns to the library, leaving nothing behind it to go back to. */
  const home = useCallback(() => {
    const depth = currentDepth();
    // Going back zero entries would reload the page.
    if (depth > 0) window.history.go(-depth);
  }, []);

  return { screen, open, replace, back, home };
}

const currentDepth = () => (window.history.state as Entry | null)?.depth ?? 0;
