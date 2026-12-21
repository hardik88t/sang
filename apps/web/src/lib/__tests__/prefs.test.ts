import { describe, it, expect } from 'vitest';
import { DEFAULT_EMOJIS, EXTRA_EMOJIS } from '@sang/core';
import { DEFAULT_PREFS, EMOJI_SLOT_COUNT, effectiveDataMode, placeEmoji, railEmojis } from '../prefs';

describe('web prefs & data saver', () => {
  it('defaults download mode to full download', () => {
    expect(DEFAULT_PREFS.dataMode).toBe('full');
    expect(effectiveDataMode(DEFAULT_PREFS)).toBe('full');
  });

  it('respects explicit dataMode overrides', () => {
    expect(effectiveDataMode({ ...DEFAULT_PREFS, dataMode: 'full' })).toBe('full');
    expect(effectiveDataMode({ ...DEFAULT_PREFS, dataMode: 'buffer' })).toBe('buffer');
    expect(effectiveDataMode({ ...DEFAULT_PREFS, dataMode: 'stream' })).toBe('stream');
  });
});

describe('emoji bar prefs', () => {
  it('defaults the on-screen bar to the more opaque setting', () => {
    expect(DEFAULT_PREFS.emojiBarOpacity).toBe('medium');
  });

  it('lets every slot of the on-screen bar be set, row and extras', () => {
    expect(EMOJI_SLOT_COUNT).toBe(DEFAULT_EMOJIS.length + EXTRA_EMOJIS.length);
    const last = EMOJI_SLOT_COUNT - 1;
    const next = placeEmoji(DEFAULT_PREFS, last, '🦄');
    expect(next.emojis).toEqual([...DEFAULT_EMOJIS]);
    expect(next.extraEmojis[EXTRA_EMOJIS.length - 1]).toBe('🦄');
    const rail = railEmojis({ ...DEFAULT_PREFS, ...next });
    expect(rail).toContain('🦄');
    expect(rail).toHaveLength(EMOJI_SLOT_COUNT);
  });

  it('swaps instead of duplicating when an emoji is already in another slot', () => {
    const extra0 = EXTRA_EMOJIS[0];
    const next = placeEmoji(DEFAULT_PREFS, 0, extra0);
    expect(next.emojis[0]).toBe(extra0);
    expect(next.extraEmojis[0]).toBe(DEFAULT_EMOJIS[0]);
    expect(new Set([...next.emojis, ...next.extraEmojis]).size).toBe(EMOJI_SLOT_COUNT);
  });

  it('ignores a saved extras list that is the wrong shape', () => {
    const rail = railEmojis({ ...DEFAULT_PREFS, extraEmojis: ['x'] });
    expect(rail).toEqual([...new Set([...DEFAULT_EMOJIS, ...EXTRA_EMOJIS])]);
  });
});
