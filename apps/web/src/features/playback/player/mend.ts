// A film that broke off: a new address when its own ran out, another try in a while when that may help, and only
// then giving up. The same for every player here.
import type { Timers } from '@sang/kit';
import { namedTimers } from './named.ts';
import { newAddressHelps, passes, type Reason } from './reasons.ts';

/** Tries again after these, while the room hears that this device is loading. */
const AGAIN_MS = [1_000, 3_000, 8_000, 15_000];
/** Playing well for this long: the next trouble is a new one. */
const WELL_MS = 20_000;
/** The same address isn't replaced twice in a row. */
const RENEW_MS = 60_000;

export interface MendingOptions {
  /** Loads the film again where it was. `url`: its new address, if it has one. */
  again(url: string | null): void;
  giveUp(why: Reason): void;
  /** A new address, or null when there's none. */
  renew?: (() => Promise<string | null>) | undefined;
  timers: Timers;
}

export function createMending({ again, giveUp, renew, timers }: MendingOptions) {
  const clocks = namedTimers<'again' | 'well'>(timers);
  let on = false;
  let run = 0;
  let tries = 0;
  let renewedAt = Number.NEGATIVE_INFINITY;
  return {
    /** Something is being done about it. */
    on: () => on,
    /** It's loaded anew, or let go: what was under way is over. */
    over() {
      run += 1;
      on = false;
      clocks.stopAll();
    },
    /** Another film, or somebody pressed "Try again": all tries are there again. */
    fresh() {
      tries = 0;
      renewedAt = Number.NEGATIVE_INFINITY;
    },
    plays() {
      if (tries && !clocks.runs('well'))
        clocks.start('well', WELL_MS, () => {
          tries = 0;
        });
    },
    async broke(why: Reason | Promise<Reason>) {
      if (on) return;
      on = true;
      const me = run;
      const what = await why;
      if (me !== run) return;
      if (newAddressHelps(what) && renew && timers.now() - renewedAt > RENEW_MS) {
        renewedAt = timers.now();
        const next = await renew().catch(() => null);
        if (me !== run) return;
        if (next) {
          again(next);
          return;
        }
      }
      const wait = AGAIN_MS[tries];
      if (passes(what) && wait !== undefined) {
        tries += 1;
        clocks.start('again', wait, () => again(null));
      } else giveUp(what);
    },
  };
}
