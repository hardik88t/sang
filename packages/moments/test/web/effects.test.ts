import type { ReactionSize } from '@sang/protocol/room';
import { describe, expect, it } from 'vitest';
import { createEffects, HEARTS_QUIET } from '../../src/web/effects.ts';

/** Sends [emoji, who, when] in a room of `people`; the kinds of effect each set off. */
const run = (people: string, taps: [string, string, number][]) => {
  const push = createEffects();
  return taps.map(([emoji, from, at]) =>
    push({ emoji, from, at, size: 1 }, [...people])
      .map((e) => e.kind)
      .join('+'),
  );
};
const fast = (emoji: string, n: number, who = 'a', every = 150): [string, string, number][] =>
  Array.from({ length: n }, (_, i) => [emoji, who, i * every]);

describe('special effects', () => {
  it('one tap, or slow ones, set off nothing [Q-337]', () => {
    for (const e of ['❤️', '😂', '🔥', '👏', '😭', '😱', '🍿']) {
      expect(run('ab', [[e, 'a', 0]])).toEqual(['']);
      expect(run('ab', fast(e, 8, 'a', 1700)).join('')).toBe('');
    }
  });

  it('collects fast hearts from the fifth, with the ones before it, until they stop [Q-338]', () => {
    const push = createEffects();
    const heart = (at: number) => push({ emoji: '❤️', from: 'a', size: 1, at }, ['a', 'b']);
    const got = Array.from({ length: 7 }, (_, i) => heart(i * 200));
    expect(got.slice(0, 4).flat()).toEqual([]);
    expect(got[4]).toEqual([{ kind: 'collect', emojis: Array(5).fill('❤️') }]);
    expect(got[6]).toEqual([{ kind: 'collect', emojis: ['❤️'] }]);
    // After a rest a single heart floats again.
    expect(heart(1200 + HEARTS_QUIET + 1000)).toEqual([]);
  });

  it('shakes for two people laughing a lot, not for one [Q-339]', () => {
    expect(run('abc', fast('😂', 12)).join('')).toBe('');
    const two = fast('😂', 12).map(([e, , at], i): [string, string, number] => [e, i % 2 ? 'b' : 'a', at]);
    expect(run('abc', two).filter(Boolean)).toEqual(['shake']);
  });

  it('keeps the flame going with every fast 🔥, and claps in waves [Q-340]', () => {
    expect(run('ab', fast('🔥', 8)).filter(Boolean)).toEqual(Array(4).fill('flame'));
    expect(run('ab', fast('👏', 14)).filter(Boolean)).toEqual(['applause', 'applause']);
  });

  it('bursts once when everyone sends the same one within a second or so [Q-341]', () => {
    expect(
      run('abc', [
        ['🍿', 'a', 0],
        ['🍿', 'b', 500],
        ['🍿', 'c', 1200],
        ['🍿', 'a', 1300],
      ]),
    ).toEqual(['', '', 'together', '']);
    expect(
      run('abc', [
        ['🍿', 'a', 0],
        ['🍿', 'b', 900],
        ['🍿', 'c', 1700],
      ]).join(''),
    ).toBe('');
    expect(
      run('ab', [
        ['🍿', 'a', 0],
        ['🎉', 'b', 100],
      ]).join(''),
    ).toBe('');
    expect(run('a', fast('🐐', 9)).join('')).toBe('');
  });

  it('dims for a second crying or shocked one, once in a while [Q-342]', () => {
    expect(run('abc', fast('😭', 5))).toEqual(['', 'dim', '', '', '']);
    expect(
      run('abc', [
        ['😱', 'a', 0],
        ['😮', 'b', 400],
      ]),
    ).toEqual(['', 'dim']);
    expect(
      run('abc', [
        ['😱', 'a', 0],
        ['😭', 'b', 400],
      ]).join(''),
    ).toBe('');
  });

  it('pops, throws confetti, kisses, haunts, snows, rains, breaks a heart and hits a ball from the third fast one [Q-343]', () => {
    for (const [e, kind] of [
      ['🍿', 'popcorn'],
      ['🎉', 'confetti'],
      ['😘', 'kisses'],
      ['👻', 'ghost'],
      ['❄️', 'snow'],
      ['❄', 'snow'],
      ['🌧️', 'rain'],
      ['⭐', 'stars'],
      ['💔', 'heartbreak'],
      ['🏏', 'six'],
    ] as const) {
      expect(run('ab', fast(e, 5))).toEqual(['', '', kind, '', '']);
    }
  });

  it('a huge one, held down, sets off its effect by itself; a big one does not [Q-344]', () => {
    const one = (emoji: string, size: ReactionSize) =>
      createEffects()({ emoji, from: 'a', size, at: 0 }, ['a', 'b']).map((e) => e.kind);
    expect(one('🍿', 2)).toEqual([]);
    expect(one('🍿', 3)).toEqual(['popcorn']);
    for (const [e, kind] of [
      ['❄️', 'snow'],
      ['🏏', 'six'],
    ] as const)
      expect([one(e, 2), one(e, 3)]).toEqual([[], [kind]]);
    expect(one('🔥', 3)).toEqual(['flame']);
    expect(one('❤️', 3)).toEqual(['collect']);
    expect(one('😂', 3)).toEqual([]);
  });
});
