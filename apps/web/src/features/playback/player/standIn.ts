import type { NotReady } from '@sang/protocol';
import { type Driver, VIDEO } from '@sang/sync';

/** Stands in while there's no screen: it can't play, and says why. */
export const standIn = (say: () => { why: NotReady; pct?: number }): Driver => ({
  limits: VIDEO,
  read: () => ({
    time: 0,
    paused: true,
    seeking: false,
    ready: false,
    ended: false,
    length: null,
    rate: 1,
    loadedAt: () => false,
    free: true,
    ...say(),
  }),
  play() {},
  pause() {},
  seek() {},
  setRate() {},
});
