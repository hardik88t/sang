import { expect, it } from 'vitest';
import { GROWS_MS, grown, growsIn } from './growing.ts';

it('grows evenly, and stops at its biggest', () => {
  expect([0, GROWS_MS / 4, GROWS_MS / 2, GROWS_MS, GROWS_MS * 9].map(grown)).toEqual([0, 0.25, 0.5, 1, 1]);
  expect(grown(-5)).toBe(0);
});

it('stands over what is pressed, and at an edge moves in until all of it is seen', () => {
  const window = { width: 840, height: 412 };
  const free = growsIn({ x: 400, y: 380, width: 32 }, 100, window);
  expect(free).toEqual({ side: 130, left: 351, top: 250, from: { x: 65, y: 130 } });
  for (const [x, y] of [
    [800, 20],
    [0, 0],
    [800, 400],
    [4, 400],
  ] as const) {
    const { side, left, top, from } = growsIn({ x, y, width: 32 }, 170, window);
    expect(left).toBeGreaterThanOrEqual(4);
    expect(top).toBeGreaterThanOrEqual(4);
    expect(left + side).toBeLessThanOrEqual(836);
    expect(top + side).toBeLessThanOrEqual(408);
    // It starts where the finger is.
    expect(left + from.x).toBeCloseTo(Math.max(x + 16, left), 5);
    expect(from.y).toBeLessThanOrEqual(side);
  }
});
