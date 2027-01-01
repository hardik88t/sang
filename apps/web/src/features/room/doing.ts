// How the film goes on this device, in the few words that the others see: in the list of people, and behind "Waiting
// for". What comes and goes in a moment isn't said, so no sign in the list ever flickers.
import type { Doing } from '@sang/protocol';
import type { Ms, Secs } from '@sang/sync';

export interface Look {
  now: Ms;
  /** The room wants the film to move. */
  playing: boolean;
  rate: number;
  /** It should be moving on this device and isn't: it loads. */
  loading: boolean;
  /** Where it is here, and how far behind the room that is. */
  time: Secs;
  behind: Secs;
  /** Up to where it is loaded without a gap. null: not known, or nothing more has to come. */
  front: Secs | null;
  /** How long the room's last answers took. */
  lags: readonly Ms[];
  /** It is being saved here as well. That fills the line, so answers are late on a good one too. */
  saving: boolean;
  /** How much of it is saved here. */
  pct: number | null;
  /** Sang is out of sight. */
  out: boolean;
}

const LOADS_MS = 1_500;
const BEHIND = { secs: 3, ms: 3_000 };
/** How long the film's loading is watched before it counts as slow, and how little of it is ahead then. */
const WATCHED_MS = 6_000;
const LITTLE: Secs = 10;
const LAG_MS = 700;
/** From the first sign of a weak line until it is said, and from the last one until it is taken back. */
const WEAK = { from: 5_000, until: 20_000 };

/** True once something has been so for `from`, until it hasn't been for `until`. */
function steadily(from: Ms, until: Ms) {
  let is = false;
  let since: Ms | null = null; // the last look disagrees with `is` since then
  return (seen: boolean, now: Ms) => {
    if (seen === is) since = null;
    else {
      since ??= now;
      if (now - since >= (seen ? from : until)) {
        is = seen;
        since = null;
      }
    }
    return is;
  };
}

export function createDoing() {
  const loads = steadily(LOADS_MS, 0);
  const lags = steadily(BEHIND.ms, 0);
  const weak = steadily(WEAK.from, WEAK.until);
  let seen: { at: Ms; front: Secs; time: Secs }[] = [];
  let came = false; // some of it, from this place on. Before that, a server somewhere may still be looking for it

  /** Less film comes than is watched, with little of it left. */
  function tooSlow({ now, front, time, rate, playing }: Look): boolean {
    const last = seen.at(-1);
    const jumped = last && (time < last.time - 1 || time > last.time + ((now - last.at) / 1000) * rate + 2);
    if (front === null || jumped || !playing) {
      seen = [];
      came = false;
    }
    if (front === null || !playing) return false;
    came ||= front > time + 0.1;
    seen = [...seen, { at: now, front, time }];
    while (seen[1] && now - seen[1].at >= WATCHED_MS) seen.shift();
    const [first] = seen;
    if (!came || !first || now - first.at < WATCHED_MS) return false;
    return front - time < LITTLE && front - first.front < ((now - first.at) / 1000) * rate;
  }

  return (look: Look): Omit<Doing, 'turn'> => {
    const late = !look.saving && look.lags.length > 1 && look.lags.every((ms) => ms > LAG_MS);
    const isWeak = weak(tooSlow(look) || late, look.now);
    const isLoading = loads(look.playing && look.loading, look.now);
    const isBehind = lags(look.playing && look.behind > BEHIND.secs, look.now);
    return {
      ...(look.pct === null ? {} : { pct: look.pct }),
      ...(isLoading ? { slow: 'load' } : isBehind ? { slow: 'behind' } : {}),
      ...(isWeak ? { weak: true } : {}),
      ...(look.out ? { out: true } : {}),
    };
  };
}
