/** Bytes that are here: the first, and the one after the last. */
export type Run = readonly [from: number, to: number];
/** In order, with a gap between each and the next. */
export type Runs = readonly Run[];

export function withRun(runs: Runs, from: number, to: number): Runs {
  if (to <= from) return runs;
  const before = runs.filter(([, end]) => end < from);
  const after = runs.filter(([start]) => start > to);
  const touched = runs.slice(before.length, runs.length - after.length);
  const joined: Run = [Math.min(from, touched[0]?.[0] ?? from), Math.max(to, touched.at(-1)?.[1] ?? to)];
  return [...before, joined, ...after];
}

export const withoutRun = (runs: Runs, from: number, to: number): Runs =>
  runs
    .flatMap(([start, end]): Run[] => [
      [start, Math.min(end, from)],
      [Math.max(start, to), end],
    ])
    .filter(([start, end]) => end > start);

/** How far one can read from here without a gap. The same place when this byte is missing. */
export const reach = (runs: Runs, at: number): number => runs.find(([from, to]) => from <= at && at < to)?.[1] ?? at;

/** The first missing stretch at or after this place. */
export function gapFrom(runs: Runs, at: number, size: number): Run | null {
  const from = reach(runs, at);
  if (from >= size) return null;
  return [from, runs.find(([start]) => start > from)?.[0] ?? size];
}

export const total = (runs: Runs): number => runs.reduce((sum, [from, to]) => sum + to - from, 0);
