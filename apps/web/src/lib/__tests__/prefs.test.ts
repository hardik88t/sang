import { describe, it, expect } from 'vitest';
import { DEFAULT_PREFS, effectiveDataMode } from '../prefs';

describe('web prefs & data saver', () => {
  it('respects explicit dataMode overrides', () => {
    expect(effectiveDataMode({ ...DEFAULT_PREFS, dataMode: 'full' })).toBe('full');
    expect(effectiveDataMode({ ...DEFAULT_PREFS, dataMode: 'buffer' })).toBe('buffer');
    expect(effectiveDataMode({ ...DEFAULT_PREFS, dataMode: 'stream' })).toBe('stream');
  });
});
