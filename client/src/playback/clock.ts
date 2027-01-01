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
/** A seek is not instant, and some web views take longer than the threshold above. */
const MAX_SEEK_LEAD_S = 1;
/** Seeking over and over would keep the element silent, however late it lands. */
const SEEK_COOLDOWN_MS = 4000;

/** How far ahead of the leader each element has to seek in order to land beside it. */
const seekLeads = new WeakMap<HTMLMediaElement, number>();
const justSeeked = new WeakSet<HTMLMediaElement>();
const lastSeek = new WeakMap<HTMLMediaElement, number>();

/** Keeps a secondary element in step with the main audio, by speed when a seek is avoidable. */
export function follow(leader: HTMLMediaElement, follower: HTMLMediaElement): void {
  const drift = leader.currentTime - follower.currentTime;
  if (leader.paused) {
    if (!follower.paused) follower.pause();
    // Moving it now means that resuming needs no seek.
    else if (Math.abs(drift) > SEEK_THRESHOLD_S && !follower.seeking) {
      follower.currentTime = leader.currentTime;
    }
    return;
  }
  if (follower.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || follower.seeking) return;
  if (leader.currentTime >= follower.duration) return;
  // Rejected only if the element is removed while it starts.
  if (follower.paused) follower.play().catch(() => {});
  let lead = seekLeads.get(follower) ?? 0;
  if (justSeeked.delete(follower)) {
    // What is left after a seek is the time it took: aim that much further the next time.
    lead = Math.min(MAX_SEEK_LEAD_S, Math.max(0, lead + drift));
    seekLeads.set(follower, lead);
  }
  const now = performance.now();
  const canSeek = now - (lastSeek.get(follower) ?? -SEEK_COOLDOWN_MS) >= SEEK_COOLDOWN_MS;
  if (Math.abs(drift) > SEEK_THRESHOLD_S && canSeek) {
    lastSeek.set(follower, now);
    follower.currentTime = leader.currentTime + lead;
    justSeeked.add(follower);
    setRate(follower, 1);
  } else {
    setRate(follower, Math.abs(drift) > DRIFT_THRESHOLD_S ? 1 + Math.sign(drift) * 0.05 : 1);
  }
}

/** The part of a media element that readiness checks need. */
export interface PlayableMedia {
  readonly readyState: number;
  addEventListener(type: "canplay" | "error", listener: () => void): void;
  removeEventListener(type: "canplay" | "error", listener: () => void): void;
}

/**
 * Resolves once the element has enough data to play from where it stands. The guide has to be
 * ready before the main audio starts, or the main audio runs ahead of it and it never catches up
 * without a seek, which silences the start of the song. Also resolves on error, so that the song
 * still plays without the guide.
 */
export function whenReadyToPlay(media: PlayableMedia | null): Promise<void> {
  if (!media || media.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      media.removeEventListener("canplay", done);
      media.removeEventListener("error", done);
      resolve();
    };
    media.addEventListener("canplay", done);
    media.addEventListener("error", done);
  });
}

/** Some web views restart the audio pipeline on every assignment, even of the same value. */
function setRate(media: HTMLMediaElement, rate: number): void {
  if (media.playbackRate !== rate) media.playbackRate = rate;
}
