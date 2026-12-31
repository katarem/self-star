import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { follow } from "./clock";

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
