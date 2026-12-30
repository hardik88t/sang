import { FakeTimers } from '@sang/kit';
import { expect, it } from 'vitest';
import { createStrain } from '../../src/features/playback/player/strain.ts';

it('a device is too busy only when many frames are dropped twice in a row, and for a minute [Q-351]', () => {
  const timers = new FakeTimers();
  const strain = createStrain(timers);
  const after = (dropped: number, total: number) => {
    strain.sample(dropped, total);
    return strain.state.get();
  };
  // Half of a hundred, then few, then half again: never twice in a row.
  expect([after(0, 0), after(50, 100), after(52, 200), after(102, 300)]).toEqual([false, false, false, false]);
  // Too few frames to judge by change nothing.
  expect(after(150, 350)).toBe(false);
  expect(after(152, 400)).toBe(true);
  timers.advance(59_000);
  expect(strain.state.get()).toBe(true);
  timers.advance(1_000);
  expect(strain.state.get()).toBe(false);
  // Another film counts from nothing again.
  expect([after(0, 5), after(60, 105)]).toEqual([false, false]);
  expect(after(120, 205)).toBe(true);
});

it('it says so again while it lasts, for what couldn’t be done about it at first', () => {
  let found = 0;
  const strain = createStrain(new FakeTimers(), () => (found += 1));
  for (let total = 0; total <= 400; total += 100) strain.sample(total / 2, total);
  expect(found).toBe(2);
});
