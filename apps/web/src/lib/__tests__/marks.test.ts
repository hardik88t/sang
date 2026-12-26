import { describe, expect, it } from 'vitest';
import { seekMarks, withReaction, type Mark } from '../marks';

describe('marks', () => {
  it('adds reactions by place, and starts over with another film', () => {
    let m = withReaction(null, 'a', 61, '😂');
    m = withReaction(m, 'a', 64, '😂');
    m = withReaction(m, 'a', 65, '😂');
    expect(m).toEqual({ movie: 'a', list: [[60, '😂', 2], [65, '😂', 1]] });
    expect(withReaction(m, null, null, '😂')).toBe(m);
    expect(withReaction(m, 'b', 0, '🔥')).toEqual({ movie: 'b', list: [[0, '🔥', 1]] });
  });

  it('shows the top emoji of each piece of the bar, and only the busiest pieces', () => {
    expect(seekMarks([[10, '😂', 1], [12, '🔥', 3], [99, '😭', 1]], 100, 10)).toEqual([{ pct: 15, emoji: '🔥' }, { pct: 95, emoji: '😭' }]);
    const many = Array.from({ length: 24 }, (_, i): Mark => [i * 10, '😂', i]);
    expect(seekMarks(many, 240)).toHaveLength(10);
    expect(seekMarks(many, 0)).toEqual([]);
  });
});
