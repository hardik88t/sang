import { describe, expect, it, vi } from 'vitest';
import {
  backoff,
  createStore,
  derive,
  FakeTimers,
  groupBy,
  livingTimers,
  randomId,
  shallowEqual,
} from '../src/index.ts';

describe('store', () => {
  it('tells listeners about changes only', () => {
    const store = createStore({ n: 1 }, shallowEqual);
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.set({ n: 1 });
    expect(heard).not.toHaveBeenCalled();
    store.update((s) => ({ n: s.n + 1 }));
    expect(heard).toHaveBeenCalledOnce();
    stop();
    store.set({ n: 9 });
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe('derive', () => {
  it('gives the same thing back while nothing changed, listened to or not', () => {
    const a = createStore(1);
    const both = derive([a], (n) => ({ big: n > 5 }), shallowEqual);
    expect(both.get()).toBe(both.get());
    const heard = vi.fn();
    const stop = both.subscribe(heard);
    a.set(2);
    expect(heard).not.toHaveBeenCalled();
    a.set(6);
    expect(heard).toHaveBeenCalledOnce();
    expect(both.get()).toEqual({ big: true });
    stop();
    a.set(1);
    expect(both.get()).toEqual({ big: false });
  });
});

it('waits longer each time, up to a point', () => {
  const at = (n: number, random: number) => backoff(n, { random: () => random });
  expect([0, 1, 2, 3].map((n) => at(n, 1))).toEqual([500, 1000, 2000, 4000]);
  expect(at(99, 1)).toBe(15_000);
  expect(at(0, 0)).toBe(350);
});

it('makes ids people can read out', () => {
  const ids = Array.from({ length: 200 }, () => randomId());
  expect(new Set(ids).size).toBe(200);
  expect(ids.every((id) => /^[2-9a-hjkmnp-z]{16}$/.test(id))).toBe(true);
});

it('runs timers in order when time moves', () => {
  const timers = new FakeTimers(0);
  const ran: string[] = [];
  timers.after(20, () => ran.push(`b${timers.now()}`));
  timers.after(10, () => {
    ran.push(`a${timers.now()}`);
    timers.after(5, () => ran.push(`c${timers.now()}`));
  });
  timers.after(12, () => ran.push('never'))();
  timers.advance(30);
  expect(ran).toEqual(['a10', 'c15', 'b20']);
  expect(timers.now()).toBe(30);
});

it('lets time stand still while the computer sleeps', () => {
  const real = new FakeTimers(0);
  const timers = livingTimers(real);
  real.advance(4_000);
  expect(timers.now()).toBe(4_000);
  real.sleep(3_600_000);
  expect(timers.now()).toBe(4_000);
  real.advance(2_000);
  expect(timers.now()).toBe(6_000);
});

it('puts things in groups, in the order they came', () => {
  const groups = groupBy(['ann', 'bo', 'al'], (name) => name[0]);
  expect([...groups]).toEqual([
    ['a', ['ann', 'al']],
    ['b', ['bo']],
  ]);
});
