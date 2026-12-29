// Whether a film may start with what is ready of it. On a slow line the first picture is there well before the next part
// of the film: started then, it would stand still again a moment later.
import type { Secs } from '@sang/sync';

/** With this many seconds ready it starts, however slowly more comes. */
const PLENTY = 5;
/** And with this many more than it should take until the next part is here. */
const SPARE = 0.5;
/** What comes sooner after another part came with it. */
const TOGETHER_MS = 200;

export function createArrivals(now: () => number = () => performance.now()) {
  let cameAt = now();
  let waited = 0; // how long the last part was waited for, in ms
  return {
    /** The player went to another place, and waits for the first part from there. */
    again() {
      waited = 0;
      cameAt = now();
    },
    /** Nothing was fetched until now: there was enough. */
    rested() {
      cameAt = now();
    },
    came() {
      const took = now() - cameAt;
      if (took > TOGETHER_MS) waited = took;
      cameAt += took;
    },
    /** `ready` seconds of film last until the next part comes, if it takes as long as the last one. */
    lasts(ready: Secs): boolean {
      const since = now() - cameAt;
      const next = since < waited ? waited - since : waited;
      return ready >= Math.min(PLENTY, next / 1000 + SPARE);
    },
  };
}
