/** Differences above this are seeks or stalls, not jitter. */
const SNAP_MS = 60;
const CORRECTION = 0.1;

/**
 * Smooth position of a media element. `currentTime` advances in steps in some web views, which
 * would make lyrics and notes move in jerks.
 */
export class MediaClock {
  private estimate = 0;
  private updatedAt = 0;

  constructor(private readonly media: HTMLMediaElement) {}

  read(now: number): number {
    const actual = this.media.currentTime * 1000;
    const expected = this.estimate + (now - this.updatedAt);
    this.updatedAt = now;
    const drift = actual - expected;
    this.estimate =
      this.media.paused || Math.abs(drift) > SNAP_MS ? actual : expected + drift * CORRECTION;
    return this.estimate;
  }
}

const SEEK_THRESHOLD_S = 0.3;
const DRIFT_THRESHOLD_S = 0.03;

/** Keeps a secondary element in step with the main audio, by speed when a seek is avoidable. */
export function follow(leader: HTMLMediaElement, follower: HTMLMediaElement): void {
  if (leader.paused) {
    if (!follower.paused) follower.pause();
    return;
  }
  if (follower.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || follower.seeking) return;
  if (leader.currentTime >= follower.duration) return;
  // Rejected only if the element is removed while it starts.
  if (follower.paused) follower.play().catch(() => {});
  const drift = leader.currentTime - follower.currentTime;
  if (Math.abs(drift) > SEEK_THRESHOLD_S) {
    follower.currentTime = leader.currentTime;
    follower.playbackRate = 1;
  } else {
    follower.playbackRate = Math.abs(drift) > DRIFT_THRESHOLD_S ? 1 + Math.sign(drift) * 0.05 : 1;
  }
}
