import { describe, expect, it } from 'vitest';
import { ago, bytes, clock, count, left, people, span, until } from '../src/ui/words.ts';

describe('how Sang says things', () => {
  it('times [Q-150, Q-434]', () => {
    expect([0, 59.9, 95, 3600, 6720].map(clock)).toEqual(['0:00', '0:59', '1:35', '1:00:00', '1:52:00']);
    expect([10, 95, 3599, 3600, 6720].map(span)).toEqual(['1 min', '2 min', '1 h', '1 h', '1 h 52 min']);
    expect(left(3300, 6720)).toBe('57 min left');
    expect(left(6719, 6720), 'never nothing left').toBe('1 min left');
  });
  it('sizes, like a phone shows them', () => {
    expect([-1, 999, 1500, 999_600, 4.2e9, 11.8e9, 2e12].map(bytes)).toEqual([
      '0 B',
      '999 B',
      '1.5 KB',
      '1 MB',
      '4.2 GB',
      '12 GB',
      '2 TB',
    ]);
  });
  it('people', () => {
    expect(people([])).toBe('');
    expect(people(['mira'])).toBe('mira');
    expect(people(['mira', 'leo', 'noor'])).toBe('mira, leo and noor');
    expect(people(['mira', 'leo', 'noor', 'sam', 'theo'])).toBe('mira, leo and 3 others');
    expect([count(1, 'video'), count(3, 'video'), count(2, 'person', 'people')]).toEqual([
      '1 video',
      '3 videos',
      '2 people',
    ]);
  });
  it('when', () => {
    const now = 1e12;
    const H = 3_600_000;
    expect([0.2, 5, 30, 24 * 6].map((h) => until(now + h * H, now))).toEqual([
      'within the hour',
      'in 5 hours',
      'in 30 hours',
      'in 6 days',
    ]);
    expect([0.01, 0.5, 5, 23, 25, 72].map((h) => ago(now - h * H, now))).toEqual([
      'just now',
      '30 min ago',
      '5 hours ago',
      '23 hours ago',
      '1 day ago',
      '3 days ago',
    ]);
  });
});
