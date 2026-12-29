// Places in a playlist are numbers with room between them, so moving a video changes one of them.

export const STEP = 1024;
/** Closer than this and the numbers would run out: the whole list is numbered anew. */
const LEAST = 1e-6;

/** A place after `before` and before `next`; null when there's no room left. Without neighbours: the ends. */
export function placeBetween(before: number | null, next: number | null): number | null {
  if (before === null) return next === null ? STEP : next - STEP;
  if (next === null) return before + STEP;
  return next - before > LEAST ? (before + next) / 2 : null;
}

/** Places for `count` more at the end. */
export const placesAfter = (last: number | null, count: number): number[] =>
  Array.from({ length: count }, (_, i) => (last ?? 0) + STEP * (i + 1));
