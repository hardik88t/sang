// The admin's list of film copies: which show, in what order, and how a copy is
// said in a line (routes/StoragePage.tsx).
import type { StoredCopy, TidyView } from '@sang/core';

/** Sizes as the storage is sold and limited: 100 GB is 100,000,000,000 bytes. */
export const gb = (bytes: number) => {
  const [n, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB'];
  return `${n >= 10 || !(n % 1) ? Math.round(n) : n.toFixed(1)} ${unit}`;
};

export type CopySort = 'new' | 'old' | 'big' | 'small' | 'person';
export const SORTS: Array<[CopySort, string]> = [['new', 'Newest first'], ['old', 'Oldest first'], ['big', 'Largest first'], ['small', 'Smallest first'], ['person', 'By who added it']];

export const NOBODY = 'An account that’s gone';
export const isPinned = (c: StoredCopy) => c.keep === 'month' || c.keep === 'forever';
export const peopleIn = (copies: StoredCopy[]) => [...new Set(copies.map((c) => c.by || NOBODY))].sort((a, b) => a.localeCompare(b));

export function listCopies(copies: StoredCopy[], { sort, by, pinned }: { sort: CopySort; by: string | null; pinned: boolean }): StoredCopy[] {
  const newest = (a: StoredCopy, b: StoredCopy) => b.created - a.created;
  const order: Record<CopySort, (a: StoredCopy, b: StoredCopy) => number> = {
    new: newest,
    old: (a, b) => -newest(a, b),
    big: (a, b) => b.bytes - a.bytes || newest(a, b),
    small: (a, b) => a.bytes - b.bytes || newest(a, b),
    person: (a, b) => (a.by || NOBODY).localeCompare(b.by || NOBODY) || newest(a, b),
  };
  return copies.filter((c) => (!by || (c.by || NOBODY) === by) && (!pinned || isPinned(c))).sort(order[sort]);
}

const HOUR = 3_600_000;
const span = (ms: number) => {
  const h = Math.max(0, ms) / HOUR;
  if (h < 1) return 'less than an hour';
  if (h < 36) return `${Math.round(h)} ${Math.round(h) === 1 ? 'hour' : 'hours'}`;
  return `${Math.round(h / 24)} days`;
};

export const copyAge = (c: StoredCopy, now = Date.now()) => (now - c.created < HOUR ? 'Just added' : `${span(now - c.created)} old`);

/** What's happening with it, or when it goes. */
export function copyStays(c: StoredCopy, now = Date.now()): string {
  if (c.state === 'copying') return `Copying · ${c.pct}%`;
  if (c.state === 'converting') return `Converting · ${c.pct}%`;
  if (c.state === 'failed') return 'Didn’t work';
  if (c.shrinking !== undefined) return `Making it smaller · ${c.shrinking}%`;
  const part = c.state === 'part' ? 'Stopped partway · ' : '';
  if (c.expires === null) return `${part}${c.keep === 'forever' ? 'Kept forever' : 'Kept'}`;
  return `${part}${c.expires <= now ? (c.playing ? 'Goes after it’s watched' : 'Goes within the hour') : `Goes in ${span(c.expires - now)}`}`;
}

/** What a film is shrunk to: a height, as small as it goes, or so many GB. `to: 0` stops it. */
export interface ShrinkTo { height?: 1080 | 720 | 480; everywhere?: boolean; to?: 0 | 2 | 3 }
export interface ShrinkWay extends ShrinkTo { label: string; sub: string }

export const canShrink = (c: StoredCopy) => c.state === 'ready' && c.kind !== 'zip' && c.shrinking === undefined;
/** The ways to make a finished film smaller. */
export function shrinkWays(c: StoredCopy): ShrinkWay[] {
  if (!canShrink(c)) return [];
  return [
    { height: 720, label: '720p, small', sub: 'Best for most films: far smaller, and still looks good' },
    { height: 1080, label: '1080p, small', sub: 'Keeps more detail, and takes more space than 720p' },
    { height: 480, label: '480p, smallest', sub: 'Fine on a phone, soft on a big screen' },
    { height: 720, everywhere: true, label: '720p for every device', sub: 'Old phones, iPhones and TVs too, but about twice as big' },
    ...([3, 2] as const).filter((to) => c.size > to * 1e9).map((to) => ({ to, label: `Fit in ${to} GB`, sub: 'Up to 1080p, on every device' })),
  ];
}

const TIDY: Record<TidyView['items'][number]['what'], [string, string]> = {
  expired: ['copy past its time', 'copies past their time'],
  half: ['copy that stopped', 'copies that stopped'],
  duplicate: ['second copy of a film', 'second copies of a film'],
  leftover: ['leftover file', 'leftover files'],
  orphan: ['film in nobody’s Library', 'films in nobody’s Library'],
};
/** "2 copies past their time · 3.1 GB", one line for each kind. */
export function tidyLines(view: TidyView): Array<{ what: string; line: string; size: string }> {
  return (Object.keys(TIDY) as Array<keyof typeof TIDY>).flatMap((what) => {
    const of = view.items.filter((i) => i.what === what);
    return of.length ? [{ what, line: `${of.length} ${TIDY[what][of.length === 1 ? 0 : 1]}`, size: gb(of.reduce((n, i) => n + i.bytes, 0)) }] : [];
  });
}

/** The film's real size, and what it holds in the bucket while that is more (an MP4 being made). */
export const sizeLine = (c: StoredCopy) => (c.size > 0 && c.bytes > c.size * 1.05 ? `${gb(c.size)} · holds ${gb(c.bytes)} for now` : gb(c.size > 0 ? c.size : c.bytes));

/** Where the space goes: each person's copies, biggest first. */
export function spaceBy(copies: StoredCopy[]): Array<{ name: string; bytes: number; count: number }> {
  const by = new Map<string, { name: string; bytes: number; count: number }>();
  for (const c of copies) {
    const name = c.by || NOBODY;
    const row = by.get(name) ?? { name, bytes: 0, count: 0 };
    row.bytes += c.bytes;
    row.count += 1;
    by.set(name, row);
  }
  return [...by.values()].sort((a, b) => b.bytes - a.bytes);
}
