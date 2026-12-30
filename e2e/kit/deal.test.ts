import { expect, test } from 'vitest';
import { deal, nameOf, timesIn } from './deal.ts';

const line = (title: string) => `  [phone] › room.spec.ts:12:1 › ${title}`;

test('every test is in exactly one part, and the parts take the same time', () => {
  const long = Array.from({ length: 40 }, (_, n) => line(`test ${n}`));
  const times = Object.fromEntries(long.map((one, n) => [nameOf(one) ?? '', (n * 7) % 19]));
  const parts = deal([...long, line('a new one')], 6, times);
  expect(parts.flat().sort()).toEqual([...long, line('a new one')].sort());
  const took = parts.map((part) => part.reduce((sum, one) => sum + (times[nameOf(one) ?? ''] ?? 5), 0));
  expect(Math.max(...took) - Math.min(...took)).toBeLessThan(5);
});

test('all machines deal the same way', () => {
  const tests = ['a', 'b', 'c', 'd'].map(line);
  expect(deal(tests, 2, {})).toEqual([
    [line('a'), line('c')],
    [line('b'), line('d')],
  ]);
});

test('reads what Playwright said on GitHub, whatever line a test stands on', () => {
  const log = `2026-01-01T00:00:00Z   \u001b[32m✓\u001b[39m   1 [phone] › specs/room.spec.ts:81:1 › comes back (as itself) [twice] (5.9s)
2026-01-01T00:00:00Z   ✓  12 [laptop] › specs/room.spec.ts:9:3 › a group › quick (850ms)
2026-01-01T00:00:00Z   -   6 [phone] › specs/keys.spec.ts:27:1 › with the keyboard alone
2026-01-01T00:00:00Z   ✓   7 [phone] › specs/film.spec.ts:1:1 › long (1.5m)
2026-01-01T00:00:00Z   35 passed (1.5m)`;
  expect(timesIn(log)).toEqual({
    'laptop room.spec.ts › a group › quick': 0.9,
    'phone film.spec.ts › long': 90,
    'phone keys.spec.ts › with the keyboard alone': 0,
    'phone room.spec.ts › comes back (as itself) [twice]': 5.9,
  });
  expect(nameOf('  [phone] › room.spec.ts:99:1 › comes back (as itself) [twice]')).toBe(
    'phone room.spec.ts › comes back (as itself) [twice]',
  );
});
