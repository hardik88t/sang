import type { FilmMarks, Mark } from '@sang/protocol/room';
import { describe, expect, it } from 'vitest';
import { MARKS_KEEP, seekMarks, withMark } from '../src/marks.ts';

describe('marks', () => {
  it('adds reactions by place, and starts over with another film [Q-352]', () => {
    let m = withMark(null, 'a', 61, '😂');
    m = withMark(m, 'a', 64.9, '😂');
    m = withMark(m, 'a', 65, '😂');
    expect(m).toEqual({
      film: 'a',
      list: [
        [60, '😂', 2],
        [65, '😂', 1],
      ],
    });
    expect(withMark(m, 'b', 0, '🔥')).toEqual({ film: 'b', list: [[0, '🔥', 1]] });
  });

  it('keeps so many, and the smallest one goes for a new one [Q-117]', () => {
    const list = Array.from({ length: MARKS_KEEP }, (_, i): Mark => [i * 5, '😂', i === 7 ? 1 : 2]);
    const next: FilmMarks = withMark({ film: 'a', list }, 'a', 9_000, '🔥');
    expect(next.list).toHaveLength(MARKS_KEEP);
    expect(next.list.some((m) => m[0] === 35)).toBe(false);
    expect(next.list.at(-1)).toEqual([9_000, '🔥', 1]);
  });

  it('shows the top emoji of each piece of the bar, and only the busiest pieces [Q-353]', () => {
    expect(
      seekMarks(
        [
          [10, '😂', 1],
          [12, '🔥', 3],
          [99, '😭', 1],
        ],
        100,
        10,
      ),
    ).toEqual([
      { pct: 15, emoji: '🔥' },
      { pct: 95, emoji: '😭' },
    ]);
    const many = Array.from({ length: 24 }, (_, i): Mark => [i * 10, '😂', i]);
    expect(seekMarks(many, 240)).toHaveLength(10);
    expect(seekMarks(many, 0)).toEqual([]);
  });
});
