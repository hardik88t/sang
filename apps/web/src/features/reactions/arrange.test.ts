import { describe, expect, it } from 'vitest';
import { placeAt, put, swapped, without } from './arrange.ts';
import { reactionOfKey } from './keys.ts';

const bar = ['a', 'b', 'c'];

describe('setting up the bar', () => {
  it('puts one in its new place, from the bar or from below', () => {
    expect([put(bar, 'a', 2), put(bar, 'c', 0), put(bar, 'x', 1), put(bar, 'x', 3)].map((b) => b.join(''))).toEqual([
      'bca',
      'cab',
      'axbc',
      'abcx',
    ]);
  });

  it('swaps the picked one, adds on the end, and keeps the last one', () => {
    expect([
      swapped(bar, 'b', 'x').join(''),
      swapped(bar, null, 'x').join(''),
      without(bar, 'b').join(''),
      without(['a'], 'a').join(''),
    ]).toEqual(['axc', 'abcx', 'ac', 'a']);
  });

  it('finds the place under the finger, in two rows and just beside the bar', () => {
    const box = { left: 100, top: 100, right: 170, bottom: 164 };
    const cells = [
      [0, 0],
      [32, 0],
      [0, 32],
    ].map(([x = 0, y = 0]) => ({ x, y, w: 30, h: 30 }));
    const at = (x: number, y: number, counted = true) => placeAt(x, y, box, cells, counted);
    expect([at(110, 110), at(150, 110), at(110, 150), at(90, 110), at(60, 110)]).toEqual([0, 1, 2, 0, -1]);
    expect([at(160, 150, false), at(105, 150, false), at(160, 150)]).toEqual([3, 2, 2]);
  });

  it('Shift and 1 to 8 are the first eight', () => {
    const emojis = [...'abcdefghij'];
    const key = (code: string, more = {}) =>
      reactionOfKey(
        { code, shiftKey: true, ctrlKey: false, altKey: false, metaKey: false, repeat: false, ...more },
        { emojis },
      );
    expect([key('Digit1'), key('Digit8'), key('Digit9'), key('Digit0'), key('KeyA')]).toEqual([
      'a',
      'h',
      null,
      null,
      null,
    ]);
    expect([
      key('Digit1', { shiftKey: false }),
      key('Digit1', { ctrlKey: true }),
      key('Digit1', { repeat: true }),
    ]).toEqual([null, null, null]);
  });
});
