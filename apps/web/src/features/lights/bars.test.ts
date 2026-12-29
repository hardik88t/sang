import { expect, test } from 'vitest';
import { barsAround } from './bars.ts';

const box = { w: 972, h: 547 };

test('a square film has a bar on each side [Q-416]', () => {
  expect(barsAround(box, { x: 212.5, y: 0, w: 547, h: 547 })).toEqual([
    { fades: 'left', size: 213 },
    { fades: 'right', size: 213 },
  ]);
});

test('a wide film has them above and below [Q-416]', () => {
  expect(barsAround(box, { x: 0, y: 66, w: 972, h: 415 })).toEqual([
    { fades: 'top', size: 66 },
    { fades: 'bottom', size: 66 },
  ]);
});

test('one that fills the box, or nearly, has none', () => {
  expect(barsAround(box, { x: 0, y: 0, w: 972, h: 547 })).toEqual([]);
  expect(barsAround(box, { x: 0, y: 5, w: 972, h: 537 })).toEqual([]);
  expect(barsAround(box, { x: -40, y: -20, w: 1052, h: 587 })).toEqual([]);
});

test('no picture yet, no light', () => {
  expect(barsAround(box, { x: 0, y: 0, w: 0, h: 0 })).toEqual([]);
  expect(barsAround({ w: 0, h: 0 }, { x: 0, y: 0, w: 16, h: 9 })).toEqual([]);
});
