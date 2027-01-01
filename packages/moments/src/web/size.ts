// How big a reaction is that was held before it was sent. Everyone sees it as big as it was for who sent it, as a part
// of their own film.

/** What a tap's own emoji is made for, in px, over a film of this height. In a smaller one it shrinks along. */
const USUAL = 30;
const FULL_HEIGHT = 200;

export const shrunk = (height: number) => Math.min(1, height / FULL_HEIGHT);

/** The biggest there is, and the ghost's: half the film's height. */
export const biggest = (height: number) => Math.min(height * 0.5, 170);

/** How big its letters are, in px. `held`: 0 as a tap, 1 as big as it gets. */
export function heldSize(held: number, height: number): number {
  const from = USUAL * shrunk(height);
  return from + (biggest(height) - from) * held;
}

/** An emoji is somewhat wider than its letters are high, and it sways. */
const WIDE = 1.3;
const SWAY = 40;

/** Where a big one flies, from the left in px: at the sides, off the middle of the film, and never past its edges.
    `at`: 0 to 1, from the far left to the far right. */
export function besides(at: number, size: number, width: number): number {
  const most = Math.max(0, width - size * WIDE - SWAY * 2);
  return SWAY + most * (at < 0.5 ? at * 0.4 : 1 - (1 - at) * 0.4);
}
