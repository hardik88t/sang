import { expect, test } from 'vitest';
import { gaps, type Shown, summary } from './instep.ts';

/** Pictures of a screen that shows second `from` at moment 0. */
const screen = (from: number, { speed = 1, every = 1000 / 30, until = 2000 } = {}): Shown[] =>
  Array.from({ length: Math.floor(until / every) }, (_, i) => ({
    at: i * every,
    second: from + (i * every * speed) / 1000,
  }));

test('says who is ahead, and by how much', () => {
  const found = gaps(screen(10), screen(10.25));
  expect(found.length).toBeGreaterThan(30);
  for (const { ms } of found) expect(ms).toBeCloseTo(250, 5);
  expect(gaps(screen(10), screen(9.9))[0]?.ms).toBeCloseTo(-100, 5);
});

test('counts the time since the last picture, at the film’s speed', () => {
  // The same place in the film, on screens that draw at different moments.
  const late = screen(10, { speed: 1.5 }).map(({ at, second }) => ({ at: at + 20, second: second + 0.03 }));
  for (const { ms } of gaps(screen(10, { speed: 1.5 }), late, 1.5)) expect(Math.abs(ms)).toBeLessThan(0.001);
});

test('leaves out the moments one of them stood still', () => {
  const stopped = screen(10).filter(({ at }) => at < 500 || at > 1200);
  expect(gaps(screen(10), stopped).some(({ at }) => at > 750 && at < 1150)).toBe(false);
});

test('sums up by size', () => {
  expect(summary([-10, 20, -30, 40].map((ms) => ({ ms })))).toEqual({ samples: 4, p50: 30, p95: 40, worst: 40 });
  expect(summary([])).toMatchObject({ samples: 0, worst: Number.NaN });
});
