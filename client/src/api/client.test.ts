import { afterEach, expect, it, vi } from "vitest";
import { ApiClient, normalizeServerUrl } from "./client";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["192.168.1.20:8000", "http://192.168.1.20:8000"],
  [" https://karaoke.example.org/ ", "https://karaoke.example.org"],
  ["https://example.org/karaoke/", "https://example.org/karaoke"],
  ["", null],
  ["http://", null],
])("normalizes the address %j", (input, expected) => {
  expect(normalizeServerUrl(input)).toBe(expected);
});

it("sends the token in the header, and in the URL only for media", async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json([]));
  vi.stubGlobal("fetch", fetch);
  const api = new ApiClient({ url: "http://server", token: "a&b" });
  await api.songs();
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe("http://server/api/songs");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer a&b");
  expect(api.mediaUrl("x", "video.mp4")).toBe(
    "http://server/api/songs/x/media/video.mp4?token=a%26b",
  );
});

it("exposes the server's error code", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ detail: { code: "song_busy", message: "Busy" } }, { status: 409 }),
  );
  await expect(new ApiClient({ url: "http://s", token: "" }).remove("x")).rejects.toMatchObject({
    code: "song_busy",
  });
});

it("reports an unreachable server", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await expect(new ApiClient({ url: "http://s", token: "" }).songs()).rejects.toMatchObject({
    code: "network",
  });
});
