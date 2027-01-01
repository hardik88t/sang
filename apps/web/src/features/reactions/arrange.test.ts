import { describe, expect, it } from 'vitest';
import { placeAt, put, without } from './arrange.ts';
import { reactionOfKey } from './keys.ts';

const bar = ['a', 'b', 'c'];

describe('setting up the bar', () => {
  it('puts one in its new place, and keeps the last one', () => {
    expect([put(bar, 'a', 2), put(bar, 'c', 0), put(bar, 'x', 3)].map((b) => b.join(''))).toEqual([
      'bca',
      'cab',
      'abcx',
    ]);
    expect([without(bar, 'b').join(''), without(['a'], 'a').join('')]).toEqual(['ac', 'a']);
  });

  it('finds the place nearest to the finger, in two rows and beside them', () => {
    const cells = [
      [0, 0],
      [32, 0],
      [0, 32],
    ].map(([x = 0, y = 0]) => ({ x, y, w: 30, h: 30 }));
    const at = (x: number, y: number) => placeAt(x, y, cells);
    expect([at(10, 10), at(50, 10), at(10, 50), at(-40, 10), at(60, 50), at(300, -200)]).toEqual([0, 1, 2, 0, 2, 1]);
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
