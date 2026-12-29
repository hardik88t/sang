// Gets a file from its link, in parts of the same size.
//
// Most sites send any part of a file, so several parts come at once, each in a
// short request of its own (`pullLanes`). A site may hand out some connections
// at a crawl and others at full speed; one long request would be stuck with the
// one it got. Parts can end in any order, and a restart asks for the missing ones.
//
// A site that only sends the whole file, or a link that opens once, is read in
// one go (`pullThrough`).

import { Fail, Trouble } from './failure.ts';
import type { Clock } from './ports.ts';
import type { Site } from './site.ts';
import { sure } from './sure.ts';
import { Taker } from './taker.ts';

/** The bucket wants every part but the last to be the same size, 5 MB or more. */
export const PART = 8 * 1024 * 1024;

export const partsIn = (size: number, part = PART): number => Math.max(1, Math.ceil(size / part));

export interface Pull {
  site: Site;
  /** The whole file's size. 0 when it isn't known yet, which only `pullThrough` can work with. */
  size: number;
  /** Is part `n` (from 1) here already? */
  has(n: number): boolean;
  /** Keeps part `n`. */
  put(n: number, bytes: Uint8Array): Promise<void>;
  signal: AbortSignal;
  clock: Clock;
  part?: number;
  stallMs?: number;
}

const SLOW_AFTER_MS = 3_000;
const CRAWL = 250; // bytes per ms: with nothing to compare with, slower than this is worth one more try
const MOST_DROPS = 2; // for one part: after that it takes as long as it takes
const MOST_TROUBLE = 6; // in a row, with nothing coming in between

/** How fast parts usually come, to tell a connection that crawls from a site that's just slow. */
class Pace {
  private readonly last: number[] = [];

  saw(bytes: number, ms: number) {
    this.last.push(bytes / Math.max(1, ms));
    if (this.last.length > 9) this.last.shift();
  }

  crawls(bytes: number, ms: number): boolean {
    if (ms < SLOW_AFTER_MS) return false;
    const speed = bytes / ms;
    if (!this.last.length) return speed < CRAWL;
    const usual = sure([...this.last].sort((a, b) => a - b)[this.last.length >> 1]);
    return speed < usual / 4;
  }
}

class Crawling extends Error {}

export async function pullLanes(pull: Pull & { lanes?: number }): Promise<void> {
  const { site, size, signal, clock, part = PART } = pull;
  const todo: number[] = [];
  for (let n = 1; n <= partsIn(size, part); n++) if (!pull.has(n)) todo.push(n);

  const pace = new Pace();
  const drops = new Map<number, number>();
  const noMore = new AbortController(); // nobody asks for another part
  const stop = new AbortController(); // and what is on its way is dropped
  const stopAll = () => {
    noMore.abort();
    stop.abort();
  };
  signal.addEventListener('abort', stopAll);
  let lanes = Math.min(pull.lanes ?? 5, todo.length);
  let trouble = 0;
  let coolUntil = 0; // it said slow down: nobody asks before this
  let ended: unknown = null;

  const get = async (n: number): Promise<Uint8Array> => {
    const from = (n - 1) * part;
    const length = Math.min(part, size - from);
    const cut = new AbortController();
    const over = () => cut.abort();
    stop.signal.addEventListener('abort', over);
    try {
      const answer = await site.ask(from, from + length - 1, cut.signal);
      if (answer.size && answer.size !== size) throw new Fail('link_changed');
      const taker = new Taker(answer.body, pull.stallMs);
      const began = clock.now();
      const mayDrop = (drops.get(n) ?? 0) < MOST_DROPS;
      const bytes = await taker
        .take(length, (got) => {
          if (stop.signal.aborted) throw new Trouble('link', 'Stopped');
          // Slow is better than nothing once the link gives no more.
          if (mayDrop && ended === null && got < length && pace.crawls(got, clock.now() - began)) throw new Crawling();
        })
        .catch((err) => {
          taker.stop();
          throw err;
        });
      if (bytes.length !== length) throw new Trouble('link', 'The connection dropped');
      pace.saw(length, clock.now() - began);
      return bytes;
    } finally {
      stop.signal.removeEventListener('abort', over);
      cut.abort(); // nothing may be left of it, or it goes on in the background
    }
  };

  const lane = async (me: number) => {
    while (ended === null && !stop.signal.aborted && me < lanes) {
      if (coolUntil > clock.now()) {
        await clock.sleep(coolUntil - clock.now(), noMore.signal);
        continue;
      }
      const n = todo.shift();
      if (n === undefined) return;
      try {
        await pull.put(n, await get(n));
        trouble = 0;
      } catch (err) {
        todo.unshift(n);
        if (err instanceof Crawling) {
          drops.set(n, (drops.get(n) ?? 0) + 1);
          continue;
        }
        if (!(err instanceof Trouble) || err.from !== 'link' || ++trouble >= MOST_TROUBLE) {
          ended ??= err;
          noMore.abort();
          // A link that says no to new requests still finishes those it answered, and each part
          // that came is more of the film to watch, or less to get again.
          if (!(err instanceof Fail) || err.code === 'link_changed') stop.abort();
          return;
        }
        // Fewer at once, and a wait for everyone that doubles.
        if (err.busy && lanes > 1) lanes--;
        if (err.busy)
          coolUntil = Math.max(
            coolUntil,
            clock.now() + Math.min(30_000, 500 * 2 ** trouble) * (0.75 + Math.random() / 2),
          );
        else await clock.sleep(250 * 2 ** trouble, noMore.signal);
      }
    }
  };

  // A lane that left while others still had work may leave parts behind, so go round until none is.
  try {
    while (todo.length && ended === null && !signal.aborted) {
      await Promise.all(Array.from({ length: lanes }, (_, me) => lane(me)));
    }
  } finally {
    signal.removeEventListener('abort', stopAll);
  }
  if (signal.aborted) throw new Trouble('link', 'Stopped');
  if (ended !== null) throw ended;
}

/**
 * Reads on from `taker`, which is at the start of part `next`, to the end.
 * Returns the file's size. A few parts are kept at once, never more than `ahead`
 * of them in memory.
 */
export async function pullThrough(pull: Pull & { taker: Taker; next: number; ahead?: number }): Promise<number> {
  const { taker, size, signal, part = PART, ahead = 3 } = pull;
  const keeping = new Set<Promise<void>>();
  let failed: unknown = null;
  let n = pull.next;
  let end = 0;
  const stop = () => taker.stop();
  signal.addEventListener('abort', stop);
  try {
    while (!taker.over && failed === null) {
      const bytes = await taker.take(part);
      if (!bytes.length) break;
      const from = (n - 1) * part;
      if (size && from + bytes.length > size) throw new Fail('link_changed');
      // A short part is only right at the very end, and the site has to agree that it is the end.
      if (bytes.length < part && size && from + bytes.length < size)
        throw new Trouble('link', 'The connection dropped');
      end = from + bytes.length;
      const keep = pull
        .put(n, bytes)
        .catch((err: unknown) => {
          failed ??= err;
        })
        .finally(() => keeping.delete(keep));
      keeping.add(keep);
      n++;
      while (keeping.size >= ahead) await Promise.race(keeping);
    }
  } finally {
    signal.removeEventListener('abort', stop);
    await Promise.all(keeping);
    taker.stop();
  }
  if (failed !== null) throw failed;
  end = end || (pull.next - 1) * part;
  if (size && end < size) throw new Trouble('link', 'The connection dropped');
  return size || end;
}
