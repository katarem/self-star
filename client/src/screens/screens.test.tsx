import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../i18n";
import i18n from "i18next";
import type { Song } from "../api/types";
import type { MicrophoneOption } from "../engine/useMicrophones";
import { ConnectScreen } from "./ConnectScreen";
import { songInProgress } from "./LibraryScreen";
import { ResultsScreen } from "./ResultsScreen";
import { assignMicrophones } from "./SetupScreen";

i18n.changeLanguage("en");
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const song = (id: string, status: Song["status"]): Song => ({
  id,
  title: "Tune",
  artist: "Band",
  durationMs: 1000,
  status,
  progress: 0,
  error: null,
  hasLyrics: true,
  hasNotes: true,
  createdAt: "",
});

function submitAddress(address: string) {
  fireEvent.change(screen.getByLabelText("Server address"), { target: { value: address } });
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
}

it("connects to a server that answers", async () => {
  vi.stubGlobal("fetch", async () => Response.json([]));
  const onConnected = vi.fn();
  render(<ConnectScreen initial={null} onConnected={onConnected} />);
  submitAddress("nas:8000");
  await vi.waitFor(() =>
    expect(onConnected).toHaveBeenCalledWith({ url: "http://nas:8000", token: "" }),
  );
});

it("explains that the access key is wrong", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ detail: { code: "unauthorized", message: "" } }, { status: 401 }),
  );
  const onConnected = vi.fn();
  render(<ConnectScreen initial={null} onConnected={onConnected} />);
  submitAddress("nas:8000");
  expect((await screen.findByRole("alert")).textContent).toBe("The access key is not correct.");
  expect(onConnected).not.toHaveBeenCalled();
});

it("follows the song that the server is processing", () => {
  const queue = [song("new", "queued"), song("old", "queued"), song("done", "ready")];
  expect(songInProgress(queue)?.id).toBe("old");
  expect(songInProgress([song("busy", "separating"), ...queue])?.id).toBe("busy");
  expect(songInProgress([song("done", "ready")])).toBeUndefined();
});

it("gives every player a different microphone while there are enough", () => {
  const options = ["a", "b", "c"].map((key) => ({ key }) as MicrophoneOption);
  const keys = (chosen: string[], count: number) =>
    assignMicrophones(options, chosen, count).map((option) => option.key);
  expect(keys(["b", "gone"], 3)).toEqual(["b", "a", "c"]);
  expect(keys([], 4)).toEqual(["a", "b", "c", "a"]);
  expect(assignMicrophones([], [], 2)).toEqual([]);
});

it("ranks the players", () => {
  render(
    <ResultsScreen
      song={song("x", "ready")}
      game={{ names: ["Ana", "Leo"], microphones: [], difficulty: "easy", linesPerTurn: null }}
      results={[
        { score: 3000, accuracy: 0.3, bestLine: null },
        { score: 9100, accuracy: 0.92, bestLine: 0 },
      ]}
      lines={[{ startMs: 0, endMs: 1, text: "hello world", words: [], notes: [] }]}
      onAgain={() => {}}
      onLibrary={() => {}}
    />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Leo wins");
  const [first, second] = screen.getAllByRole("listitem");
  expect(first?.textContent).toContain("9,100");
  expect(first?.textContent).toContain("hello world");
  expect(second?.textContent).toContain("Backing singer");
});
