import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createStallReporter, jumpPast } from '../filmStall';
import { createStrainWatch } from '../filmStrain';

let said: boolean[];
const player = (over: { at?: number; to?: number; readyState?: number } = {}) => ({
  currentTime: over.at ?? 10, readyState: over.readyState ?? 2, ended: false,
  buffered: { length: 1, start: () => 0, end: () => over.to ?? 60 } as unknown as TimeRanges,
});
const playing = () => { const s = createStallReporter((l) => said.push(l)); s.ready(); said = []; return s; };

beforeEach(() => { vi.useFakeTimers(); said = []; });
afterEach(() => vi.useRealTimers());

it('a hiccup with plenty loaded never reaches the room', () => {
  const s = playing();
  s.notReady(player());
  vi.advanceTimersByTime(500);
  s.ready();
  vi.advanceTimersByTime(5000);
  expect(said).not.toContain(true);
});

it('a stall that lasts does, once', () => {
  const s = playing(), v = player();
  s.notReady(v);
  vi.advanceTimersByTime(600);
  s.notReady(v);
  vi.advanceTimersByTime(400);
  s.notReady(v);
  expect(said).toEqual([true]);
});

it('nothing loaded, or a film that never started, is said at once', () => {
  playing().notReady(player({ to: 10.1 }));
  expect(said).toEqual([true]);
  said = [];
  createStallReporter((l) => said.push(l)).notReady(player());
  expect(said).toEqual([true]);
});

it("Sang's own small jump isn't loading, unless it hangs", () => {
  const s = playing();
  s.smallJump();
  s.notReady(player({ readyState: 1 }));
  vi.advanceTimersByTime(3000);
  expect(said).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(said).toEqual([true]);
});

it('another film drops what was pending', () => {
  const s = playing();
  s.notReady(player());
  s.reset();
  vi.advanceTimersByTime(5000);
  expect(said).toEqual([]);
});

it('no small jump while the room only waits for someone; a real pause lines up exactly', () => {
  expect(jumpPast({ playing: true, running: false })).toBe(2);
  expect(jumpPast({ playing: true, running: true })).toBe(2);
  expect(jumpPast({ playing: false, running: false })).toBe(0.15);
  expect(jumpPast({ playing: true, running: false, hold: { id: 1 } })).toBe(0.15);
});

it('strain: only when many frames are dropped twice in a row', () => {
  const w = createStrainWatch();
  expect([w.sample(0, 0), w.sample(50, 100), w.sample(52, 200), w.sample(102, 300)]).toEqual([false, false, false, false]);
  expect(w.sample(152, 400)).toBe(true);
  expect(w.sample(0, 5)).toBe(false);
});
