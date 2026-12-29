import { expect, it } from 'vitest';
import { gapFrom, type Runs, reach, total, withoutRun, withRun } from '../src/index.ts';

it('joins stretches that touch, and keeps the gap a jump left [Q-383]', () => {
  const jumped = [
    [0, 10],
    [10, 20],
    [50, 60],
    [45, 50],
  ].reduce<Runs>((runs, [from = 0, to = 0]) => withRun(runs, from, to), []);
  expect(jumped).toEqual([
    [0, 20],
    [45, 60],
  ]);
  expect([total(jumped), reach(jumped, 5), reach(jumped, 30)]).toEqual([35, 20, 30]);
  expect(gapFrom(jumped, 5, 100)).toEqual([20, 45]);
  expect(gapFrom(jumped, 50, 100)).toEqual([60, 100]);
  expect(withRun(jumped, 15, 50)).toEqual([[0, 60]]);
  expect(withoutRun(jumped, 10, 50)).toEqual([
    [0, 10],
    [50, 60],
  ]);
});
