// The emojis, put in order. Each is there once.

/** `emoji` at place `at` of the others. */
export function put(bar: readonly string[], emoji: string, at: number): string[] {
  const rest = bar.filter((e) => e !== emoji);
  return [...rest.slice(0, at), emoji, ...rest.slice(at)];
}

/** `shown` was put in order where some of `all` can't be seen. Those go back behind the one each of them came after. */
export function weave(shown: readonly string[], all: readonly string[], unseen: (emoji: string) => boolean): string[] {
  const next = [...shown];
  all.forEach((emoji, i) => {
    if (!unseen(emoji) || next.includes(emoji)) return;
    const before = all.slice(0, i).findLast((e) => next.includes(e));
    next.splice(before === undefined ? 0 : next.indexOf(before) + 1, 0, emoji);
  });
  return next;
}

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
