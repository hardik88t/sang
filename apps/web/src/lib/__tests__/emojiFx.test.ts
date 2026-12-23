import { describe, expect, it } from 'vitest';
import { createEmojiFx, HEARTS_QUIET } from '../emojiFx';

/** Sends [emoji, who, when] in a room of `people`; the kinds of effect each set off. */
const run = (people: number[], taps: [string, number, number][]) => {
  const push = createEmojiFx();
  return taps.map(([emoji, from, at]) => push(emoji, from, people, at).map((e) => e.kind).join('+'));
};
const fast = (emoji: string, n: number, who = 1, every = 150): [string, number, number][] => Array.from({ length: n }, (_, i) => [emoji, who, i * every]);

describe('special effects', () => {
  it('one tap, or slow ones, set off nothing', () => {
    for (const e of ['❤️', '😂', '🔥', '👏', '😭', '😱', '🍿']) {
      expect(run([1, 2], [[e, 1, 0]])).toEqual(['']);
      expect(run([1, 2], fast(e, 8, 1, 1700)).join('')).toBe('');
    }
  });

  it('collects fast hearts from the fifth, with the ones before it, until they stop', () => {
    const push = createEmojiFx();
    const got = Array.from({ length: 7 }, (_, i) => push('❤️', 1, [1, 2], i * 200));
    expect(got.slice(0, 4).flat()).toEqual([]);
    expect(got[4]).toEqual([{ kind: 'collect', emojis: Array(5).fill('❤️') }]);
    expect(got[6]).toEqual([{ kind: 'collect', emojis: ['❤️'] }]);
    // After a rest a single heart floats again.
    expect(push('❤️', 1, [1, 2], 1200 + HEARTS_QUIET + 1000)).toEqual([]);
  });

  it('shakes for two people laughing a lot, not for one', () => {
    expect(run([1, 2, 3], fast('😂', 12)).join('')).toBe('');
    const two = fast('😂', 12).map(([e, , at], i): [string, number, number] => [e, (i % 2) + 1, at]);
    expect(run([1, 2, 3], two).filter(Boolean)).toEqual(['shake']);
  });

  it('keeps the flame going with every fast 🔥, and claps in waves', () => {
    expect(run([1, 2], fast('🔥', 8)).filter(Boolean)).toEqual(Array(4).fill('flame'));
    expect(run([1, 2], fast('👏', 14)).filter(Boolean)).toEqual(['applause', 'applause']);
  });

  it('bursts once when everyone sends the same one within a second or so', () => {
    expect(run([1, 2, 3], [['🍿', 1, 0], ['🍿', 2, 500], ['🍿', 3, 1200], ['🍿', 1, 1300]])).toEqual(['', '', 'together', '']);
    expect(run([1, 2, 3], [['🍿', 1, 0], ['🍿', 2, 900], ['🍿', 3, 1700]]).join('')).toBe('');
    expect(run([1, 2], [['🍿', 1, 0], ['🎉', 2, 100]]).join('')).toBe('');
    expect(run([1], fast('🍿', 9)).join('')).toBe('');
  });

  it('dims for a second crying or shocked one, once in a while', () => {
    expect(run([1, 2, 3], fast('😭', 5))).toEqual(['', 'dim', '', '', '']);
    expect(run([1, 2, 3], [['😱', 1, 0], ['😮', 2, 400]])).toEqual(['', 'dim']);
    expect(run([1, 2, 3], [['😱', 1, 0], ['😭', 2, 400]]).join('')).toBe('');
  });
});
