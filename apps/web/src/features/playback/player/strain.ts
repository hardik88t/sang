import { createStore, type Timers } from '@sang/kit';

const WINDOW_FRAMES = 100;
const TOO_MANY = 0.2;
const EASE_MS = 60_000;

/**
 * Is this device too busy to show the film? Fed the player's frame counts once a second. `state` is true for a
 * minute after a fifth of the frames were dropped twice in a row: cameras and effects ease off then. `found` is called
 * each time that is so, also while `state` is true already: what couldn't be done about it at first may work by now.
 */
export function createStrain(timers: Timers, found: () => void = () => {}) {
  const state = createStore(false);
  let from: { dropped: number; total: number } | null = null;
  let bad = 0;
  let stopTimer: (() => void) | null = null;

  function strained() {
    bad = 0;
    state.set(true);
    stopTimer?.();
    stopTimer = timers.after(EASE_MS, () => state.set(false));
    found();
  }
  function sample(dropped: number, total: number) {
    if (!from || total < from.total || dropped < from.dropped) {
      from = { dropped, total };
      bad = 0;
      return;
    }
    const frames = total - from.total;
    if (frames < WINDOW_FRAMES) return;
    bad = (dropped - from.dropped) / frames > TOO_MANY ? bad + 1 : 0;
    from = { dropped, total };
    if (bad >= 2) strained();
  }
  return {
    state,
    reset() {
      from = null;
      bad = 0;
    },
    sample,
    look(video: HTMLVideoElement) {
      const seen = video.getVideoPlaybackQuality?.();
      if (seen) sample(seen.droppedVideoFrames, seen.totalVideoFrames);
    },
    stop: () => stopTimer?.(),
  };
}
