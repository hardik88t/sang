import { describe, expect, it } from 'vitest';
import { DEFAULT_EMOJIS, EMOJI_CHOICES, emojisIn, oneEmoji } from '../src/emojis.ts';

describe('one emoji [Q-436]', () => {
  it.each(['😂', '❤️', '❤️‍🔥', '👨‍👩‍👧', '🇮🇳', '#️⃣', '👋🏽'])('is %s', (e) => {
    expect(oneEmoji(` ${e} `)).toBe(e);
  });
  it.each(['', 'a', '7', '😂😂', '😂 ok', 'ok', '!', null, 5, '😂'.repeat(20)])('is not %s', (e) => {
    expect(oneEmoji(e)).toBeNull();
  });
  it('is every one offered', () => {
    expect(DEFAULT_EMOJIS).toHaveLength(16);
    for (const e of ['❄️', '🌧️']) expect([EMOJI_CHOICES.includes(e), DEFAULT_EMOJIS.includes(e)]).toEqual([true, false]);
    expect([...DEFAULT_EMOJIS, ...EMOJI_CHOICES].filter((e) => oneEmoji(e) !== e)).toEqual([]);
    expect(new Set(EMOJI_CHOICES).size).toBe(123);
  });
  it('is found among others, and nothing else is', () => {
    expect(emojisIn('🦖👨‍👩‍👧 ok 👋🏽7')).toEqual(['🦖', '👨‍👩‍👧', '👋🏽']);
    expect(emojisIn('no')).toEqual([]);
  });
});
