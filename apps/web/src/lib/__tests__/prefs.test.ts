import { describe, it, expect } from 'vitest';
import { DEFAULT_PREFS, effectiveDataMode } from '../prefs';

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
