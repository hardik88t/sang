// The bar's emojis, put in order. Each is on it once, and at least one stays.

/** `emoji` at place `at` of the others. */
export function put(bar: readonly string[], emoji: string, at: number): string[] {
  const rest = bar.filter((e) => e !== emoji);
  return [...rest.slice(0, at), emoji, ...rest.slice(at)];
}

export const without = (bar: readonly string[], emoji: string): readonly string[] =>
  bar.length > 1 ? bar.filter((e) => e !== emoji) : bar;

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Which place is nearest to the finger. `cells`: the places as they are now, in order; `x` and `y` from the same corner. */
export function placeAt(x: number, y: number, cells: readonly Cell[]): number {
  let best = 0;
  let least = Infinity;
  cells.forEach((cell, i) => {
    // There are rows: a finger is in one before it is between two.
    const far = Math.hypot(x - cell.x - cell.w / 2, (y - cell.y - cell.h / 2) * 2);
    if (far < least) {
      least = far;
      best = i;
    }
  });
  return best;
}
