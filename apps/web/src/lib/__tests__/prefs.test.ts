import { describe, it, expect } from 'vitest';
import { DEFAULT_EMOJIS, EMOJI_CHOICES, EXTRA_EMOJIS } from '@sang/core';
import { DEFAULT_PREFS, effectiveDataMode, myBar } from '../prefs';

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

  it('keeps what was picked when the bar had two parts', () => {
    const emojis = ['🦄', ...DEFAULT_EMOJIS.slice(1)];
    expect(myBar({ ...DEFAULT_PREFS, emojis })).toEqual([...emojis, ...EXTRA_EMOJIS]);
    const extraEmojis = ['🐐', ...EXTRA_EMOJIS.slice(1)];
    expect(myBar({ ...DEFAULT_PREFS, emojis, extraEmojis })).toEqual([...emojis, ...extraEmojis]);
  });

  it('takes a bar of any length, each emoji once', () => {
    expect(myBar(DEFAULT_PREFS)).toEqual([...DEFAULT_EMOJIS, ...EXTRA_EMOJIS]);
    expect(myBar({ ...DEFAULT_PREFS, emojis: ['🔥'], extraEmojis: [] })).toEqual(['🔥']);
    const long = [...EMOJI_CHOICES];
    expect(myBar({ ...DEFAULT_PREFS, emojis: long, extraEmojis: [] })).toEqual(long);
    expect(myBar({ ...DEFAULT_PREFS, emojis: ['🔥', '🍿', '🔥'], extraEmojis: [] })).toEqual(['🔥', '🍿']);
  });

  it('goes back to the built-in ones when what was saved isn’t emojis, or is nothing', () => {
    expect(myBar({ ...DEFAULT_PREFS, extraEmojis: ['x'] })).toEqual([...DEFAULT_EMOJIS, ...EXTRA_EMOJIS]);
    expect(myBar({ ...DEFAULT_PREFS, emojis: [], extraEmojis: [] })).toEqual([...DEFAULT_EMOJIS]);
  });
});
