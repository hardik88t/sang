// An emoji that grows while it's held: how far it is, and where it stands so that all of it can be seen.

/** A finger that stays this long holds it: until then it's a tap. */
export const GROWS_FROM_MS = 250;
/** From a tap's size to the biggest there is. */
export const GROWS_MS = 1_750;

/** How far it has grown after so many ms of growing, from 0 to 1. */
export const grown = (ms: number) => Math.round(Math.min(1, Math.max(0, ms / GROWS_MS)) * 100) / 100;

/** An emoji is somewhat wider than its letters are high. */
const WIDE = 1.3;
const EDGE = 4;

/**
 * The square it fills at its biggest, all of it in the window, and the point in there it grows from: over the middle of
 * what is pressed, as near as that gets.
 */
export function growsIn(
  pressed: { x: number; y: number; width: number },
  biggest: number,
  window: { width: number; height: number },
) {
  const side = biggest * WIDE;
  const within = (at: number, length: number) => Math.max(EDGE, Math.min(at, length - side - EDGE));
  const middle = pressed.x + pressed.width / 2;
  const left = within(middle - side / 2, window.width);
  const top = within(pressed.y - side, window.height);
  const inside = (at: number) => Math.max(0, Math.min(side, at));
  return { side, left, top, from: { x: inside(middle - left), y: inside(pressed.y - top) } };
}
