// The seek bar's sums: where a finger is in the film, what the bar says, and
// what has been loaded or saved.
import type { Secs } from '@sang/sync';
import { t } from '@sang/words';
import { count } from '@/ui/words.ts';
import type { Chapter, Range } from '../player/types.ts';

/** 1:02:03, 2:05. */
export function clockText(secs: Secs): string {
  const s = Math.max(0, Math.floor(secs));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** The same for someone who hears it: "1 hour 2 minutes 3 seconds". */
export function spokenTime(secs: Secs): string {
  const s = Math.max(0, Math.floor(secs));
  const parts = [
    [Math.floor(s / 3600), 'hour'],
    [Math.floor(s / 60) % 60, 'minute'],
    [s % 60, 'second'],
  ] as const;
  return (
    parts
      .filter(([n]) => n)
      .map(([n, one]) => count(n, one))
      .join(' ') || count(0, 'second')
  );
}
export const barText = (time: Secs, length: Secs, chapter?: string): string =>
  [t('{at} of {length}', { at: spokenTime(time), length: spokenTime(length) }), ...(chapter ? [chapter] : [])].join(
    ', ',
  );

export const placeAt = (x: number, bar: { left: number; width: number }, length: Secs): Secs =>
  Math.max(0, Math.min(1, (x - bar.left) / Math.max(1, bar.width))) * length;

/** Parts of the bar, in percent of its width. Bits too small to see are left out, and near ones joined. */
export function barParts(
  ranges: readonly Range[],
  length: Secs,
  joinWithin = length / 400,
): Array<{ left: number; width: number }> {
  const out: Array<[Secs, Secs]> = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from - last[1] <= joinWithin) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out
    .filter(([from, to]) => to - from > length / 1000)
    .map(([from, to]) => ({ left: (from / length) * 100, width: ((Math.min(to, length) - from) / length) * 100 }));
}

export function chapterAt(chapters: readonly Chapter[], time: Secs): string | undefined {
  return chapters.findLast((c) => c.at <= time)?.title;
}

/** With the keyboard on the bar. null: that key isn't the bar's. */
export function barKey(key: string, time: Secs, length: Secs): Secs | null {
  const by: Record<string, Secs> = {
    ArrowLeft: -5,
    ArrowDown: -5,
    ArrowRight: 5,
    ArrowUp: 5,
    PageDown: -60,
    PageUp: 60,
  };
  if (key === 'Home') return 0;
  if (key === 'End') return length;
  const step = by[key];
  return step === undefined ? null : Math.max(0, Math.min(length, time + step));
}
