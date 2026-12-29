export interface BackoffOptions {
  /** The first wait, in ms. It doubles from there. */
  first?: number;
  most?: number;
  /** How much of each wait is left to chance (0 to 1), so that everyone doesn't come back at the same moment. */
  spread?: number;
  random?: () => number;
}

/** How long to wait before try `n` (0 is the first one after a failure). */
export function backoff(
  n: number,
  { first = 500, most = 15_000, spread = 0.3, random = Math.random }: BackoffOptions = {},
) {
  const wait = Math.min(most, first * 2 ** Math.min(n, 30));
  return Math.round(wait * (1 - spread + spread * random()));
}
