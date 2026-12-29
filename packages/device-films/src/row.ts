import type { Why } from './answer.ts';
import { type Runs, total } from './runs.ts';

/** What this device knows of a film. `Film` is what the page needs to show and play it. */
export interface Row<Film = unknown> {
  /** Its folder. Another version of the film gets another one, so their bytes never mix. */
  id: string;
  key: string;
  /** Which file is behind the key. Null until it has been opened: then nothing of it is here yet. */
  version: string | null;
  film: Film | null;
  size: number | null;
  etag: string | null;
  /** Where that tag is from. */
  site: string | null;
  /** Its site gives another tag for the same file each time, so tags say nothing. */
  loose: boolean;
  have: Runs;
  /** When it was last watched, or asked for. */
  used: number;
  /** Someone downloaded it: it never goes by itself. */
  kept: boolean;
  /** Its place among the downloads. Null when it isn't one, or it's done. */
  queued: number | null;
  paused: boolean;
  /** Why it stopped. Set also while it's trying again. */
  why: Why | null;
  /** The room it was seen in, which may be the only place where this person can. */
  room: string | null;
  /** Whose it is: several people may use one device. */
  who: readonly string[];
}

export type State = 'waiting' | 'saving' | 'paused' | 'failed' | 'done' | 'part';

export const isDone = ({ size, have }: Pick<Row, 'size' | 'have'>) => size !== null && total(have) === size;
/** The site or this device says no. With `network` it's only a matter of time. */
export const isStuck = (why: Why | null) => why !== null && why !== 'network';
/** Only a tap tries this one again. */
export const isForGood = (why: Why | null) => why === 'gone' || why === 'closed';

export const withName = (who: readonly string[], name: string) => (who.includes(name) ? who : [...who, name]);

export function stateOf(row: Row, running: boolean): State {
  if (isDone(row)) return 'done';
  if (row.paused) return 'paused';
  if (isStuck(row.why)) return 'failed';
  if (running) return 'saving';
  return row.queued === null ? 'part' : 'waiting';
}

const isFree = ({ kept, queued }: Pick<Row, 'kept' | 'queued'>) => !kept && queued === null;

const WEEK_MS = 7 * 24 * 3600_000;
/** What nobody watched for a week and nobody asked to keep. */
export const stale = <R extends Pick<Row, 'kept' | 'queued' | 'used'>>(rows: readonly R[], now: number): R[] =>
  rows.filter((row) => isFree(row) && row.used < now - WEEK_MS);

/** What may go when this device is full, in this order: what can't be watched whole anyway, then the longest unwatched. */
export const spare = <F>(rows: readonly Row<F>[]): Row<F>[] =>
  rows.filter(isFree).sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || a.used - b.used);
