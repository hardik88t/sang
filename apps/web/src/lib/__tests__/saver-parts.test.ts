import { describe, expect, it } from 'vitest';
import { savedParts } from '../saver';

describe('saved parts of a film', () => {
  it('joins neighbouring pieces and keeps the gaps after a skip', () => {
    expect(savedParts(new Set([0, 1, 2, 7, 8]), 10)).toEqual([[0, 30], [70, 90]]);
    expect(savedParts(new Set(), 10)).toEqual([]);
    expect(savedParts(new Set([3]), 0)).toEqual([]);
  });
});
