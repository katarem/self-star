import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Song } from "./api/types";
import { useNavigation } from "./navigation";

it("goes home without leaving old screens to go back to", async () => {
  const { result } = renderHook(useNavigation);
  const song = { id: "x" } as Song;
  act(() => result.current.open({ name: "setup", song }));
  act(() => result.current.open({ name: "sing", song, game: null }));
  act(() => result.current.home());
  await waitFor(() => expect(result.current.screen.name).toBe("library"));
  expect(window.history.state.depth).toBe(0);
});

it("skips replaced screens when going back", async () => {
  const { result } = renderHook(useNavigation);
  act(() => result.current.open({ name: "create" }));
  act(() => result.current.replace({ name: "settings" }));
  expect(result.current.screen.name).toBe("settings");
  act(() => result.current.back());
  await waitFor(() => expect(result.current.screen.name).toBe("library"));
});
