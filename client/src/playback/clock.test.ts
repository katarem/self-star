import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { follow, whenReadyToPlay } from "./clock";

function media(currentTime: number, paused = false) {
  return {
    currentTime,
    paused,
    seeking: false,
    duration: 200,
    readyState: 4,
    playbackRate: 1,
    play: vi.fn(async () => {}),
    pause: vi.fn(),
  } as unknown as HTMLMediaElement & { currentTime: number };
}

describe("follow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("moves a paused follower next to a paused leader", () => {
    const follower = media(0, true);
    follow(media(30, true), follower);
    expect(follower.currentTime).toBe(30);
  });

  it("aims further ahead when a seek lands late", () => {
    const leader = media(30);
    const follower = media(0);
    follow(leader, follower);
    expect(follower.currentTime).toBe(30);

    // The seek took 400 ms: seeking right away again would keep the follower silent.
    leader.currentTime = 30.4;
    follow(leader, follower);
    expect(follower.currentTime).toBe(30);
    expect(follower.playbackRate).toBeGreaterThan(1);

    vi.advanceTimersByTime(4000);
    leader.currentTime = 34.4;
    follower.currentTime = 34;
    follow(leader, follower);
    expect(follower.currentTime).toBeCloseTo(34.8);
  });
});

describe("whenReadyToPlay", () => {
  function loading(readyState: number) {
    const target = new EventTarget();
    return {
      readyState,
      addEventListener: (type: "canplay" | "error", listener: () => void) =>
        target.addEventListener(type, listener),
      removeEventListener: (type: "canplay" | "error", listener: () => void) =>
        target.removeEventListener(type, listener),
      fire: (type: "canplay" | "error") => target.dispatchEvent(new Event(type)),
    };
  }

  it("resolves at once when the element can already play", async () => {
    await expect(whenReadyToPlay(loading(4))).resolves.toBeUndefined();
  });

  it("waits for canplay before the main audio may start", async () => {
    const guide = loading(1);
    let resolved = false;
    const waiting = whenReadyToPlay(guide).then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    guide.fire("canplay");
    await waiting;
    expect(resolved).toBe(true);
  });

  it("does not block the song when the guide fails to load", async () => {
    const guide = loading(0);
    const waiting = whenReadyToPlay(guide);
    guide.fire("error");
    await expect(waiting).resolves.toBeUndefined();
  });
});
