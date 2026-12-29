import { FakeTimers } from '@sang/kit';
import { expect, it } from 'vitest';
import { Easing } from '../../src/web/easing.ts';

it('a busy device gets fewer pictures, and all of them again once it is calm', () => {
  const timers = new FakeTimers();
  const said: (number | null)[] = [];
  const easing = new Easing((fps) => said.push(fps), timers);
  easing.strained();
  timers.advance(20_000);
  easing.strained();
  easing.strained();
  expect(said).toEqual([6, 3]);
  timers.advance(29_000);
  expect(easing.fps).toBe(3);
  timers.advance(1_000);
  expect(easing.fps).toBe(6);
  timers.advance(30_000);
  expect(said).toEqual([6, 3, 6, null]);
  // Too early: the next wait is twice as long.
  easing.strained();
  timers.advance(59_000);
  expect(easing.fps).toBe(6);
  timers.advance(1_000);
  expect(easing.fps).toBe(null);
  easing.strained();
  easing.reset();
  timers.advance(600_000);
  expect(said.slice(4)).toEqual([6, null, 6, null]);
});
