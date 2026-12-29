// The bar's emojis, put in order. Each is on it once, and at least one stays.

/** `emoji` at place `at` of the others, whether it was on the bar or not. */
export function put(bar: readonly string[], emoji: string, at: number): string[] {
  const rest = bar.filter((e) => e !== emoji);
  return [...rest.slice(0, at), emoji, ...rest.slice(at)];
}

export const without = (bar: readonly string[], emoji: string): readonly string[] =>
  bar.length > 1 ? bar.filter((e) => e !== emoji) : bar;

/** In place of `old`, or with none picked on the end. */
export const swapped = (bar: readonly string[], old: string | null, emoji: string): string[] =>
  old ? bar.map((e) => (e === old ? emoji : e)) : [...bar, emoji];

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const NEAR = 16; // px around the bar that still count as on it

/**
 * Which place on the bar is under the finger, or -1 off it. `cells`: the places as they
 * are now, in order, from the bar's corner. `counted`: the dragged one is among them.
 */
export function placeAt(x: number, y: number, bar: Box, cells: readonly Cell[], counted: boolean): number {
  if (x < bar.left - NEAR || x > bar.right + NEAR || y < bar.top - NEAR || y > bar.bottom + NEAR) return -1;
  let best = 0;
  let least = Infinity;
  cells.forEach((cell, i) => {
    // The bar has rows: a finger is in one before it is between two.
    const far = Math.hypot(x - bar.left - cell.x - cell.w / 2, (y - bar.top - cell.y - cell.h / 2) * 2);
    if (far < least) {
      least = far;
      best = i;
    }
  });
  const last = cells.at(-1);
  const after = !counted && last && best === cells.length - 1 && x > bar.left + last.x + last.w / 2;
  return after ? cells.length : best;
}
