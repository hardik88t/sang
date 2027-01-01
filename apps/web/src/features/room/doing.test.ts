import { expect, test } from 'vitest';
import { createDoing, type Look } from './doing.ts';

/** Watches a film for so many seconds, one look a second. `fills`: how many seconds of it come in one. */
function watching(step = createDoing()) {
  const at = { now: 0, time: 0, front: 0 };
  return (
    secs: number,
    { fills = 1, moves = true, ...look }: Partial<Look> & { fills?: number; moves?: boolean } = {},
  ) => {
    let said = {};
    for (let i = 0; i < secs; i++) {
      at.now += 1_000;
      at.front += fills;
      if (moves) at.time = Math.min(at.time + 1, at.front);
      said = step({
        ...at,
        playing: true,
        rate: 1,
        loading: false,
        behind: 0,
        lags: [40, 60],
        saving: false,
        pct: null,
        out: false,
        ...look,
      });
    }
    return said;
  };
}

test('a film that goes as it should says nothing but how much of it is saved', () => {
  const watch = watching();
  expect(watch(30, { fills: 3 })).toEqual({});
  expect(watch(1, { pct: 64 })).toEqual({ pct: 64 });
});

test('a short stop isn’t said, a real one is, and is taken back at once', () => {
  const watch = watching();
  watch(20, { fills: 3 });
  expect(watch(1, { loading: true })).toEqual({});
  expect(watch(2, { loading: true })).toEqual({ slow: 'load' });
  expect(watch(1)).toEqual({});
  expect(watch(4, { behind: 8 })).toEqual({ slow: 'behind' });
});

test('internet too slow for the film is weak, and stays so until it has been good for a while', () => {
  const watch = watching();
  watch(4, { fills: 2 });
  expect(watch(8, { fills: 0.4 })).toEqual({});
  expect(watch(8, { fills: 0.4 })).toEqual({ weak: true });
  expect(watch(10, { fills: 3 })).toEqual({ weak: true });
  expect(watch(20, { fills: 3 })).toEqual({});
});

test('a film of which nothing has come yet says nothing about the internet', () => {
  expect(watching()(40, { fills: 0, loading: true })).toEqual({ slow: 'load' });
});

test('a browser that stops loading with enough of the film ahead isn’t on a weak line, and neither is a paused one', () => {
  const watch = watching();
  watch(20, { fills: 3 });
  expect(watch(25, { fills: 0 })).toEqual({});
  expect(watching()(40, { fills: 0.1, playing: false, moves: false })).toEqual({});
});

test('answers that come late say it too, unless a film is being saved over the same line', () => {
  const slow = { fills: 3, lags: [900, 1_200] };
  expect(watching()(10, slow)).toEqual({ weak: true });
  expect(watching()(10, { ...slow, saving: true })).toEqual({});
  expect(watching()(10, { ...slow, lags: [900, 80] })).toEqual({});
});

test('out of sight is said at once', () => {
  const watch = watching();
  expect(watch(1, { out: true })).toEqual({ out: true });
  expect(watch(1)).toEqual({});
});
