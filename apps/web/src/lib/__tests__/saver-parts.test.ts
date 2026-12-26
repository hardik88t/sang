import { describe, expect, it } from 'vitest';
import { savedLayer, savedParts } from '../saver';

describe('saved parts of a film', () => {
  it('joins neighbouring pieces and keeps the gaps after a skip', () => {
    expect(savedParts(new Set([0, 1, 2, 7, 8]), 10)).toEqual([[0, 30], [70, 90]]);
    expect(savedParts(new Set(), 10)).toEqual([]);
    expect(savedParts(new Set([3]), 0)).toEqual([]);
  });

  it('paints each stretch into the seek bar track, and nothing when there are none', () => {
    expect(savedLayer([])).toBeUndefined();
    expect(savedLayer([[0, 30], [70, 90]])).toContain('rgba(52, 211, 153, 0.28) 70%, rgba(52, 211, 153, 0.28) 90%');
  });
});
