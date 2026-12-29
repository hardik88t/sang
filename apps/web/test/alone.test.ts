import { describe, expect, it } from 'vitest';
import { shuffled } from '@/features/queue/bring.ts';
import { nameAfter } from '@/screens/rooms/names.ts';

describe('a room named after the film', () => {
  it('keeps a short name, and cuts a long one where a word ends', () => {
    expect(nameAfter(' Night Ferry ')).toBe('Night Ferry');
    expect(nameAfter('The Lantern Keeper and the Long Way Home', 20)).toBe('The Lantern Keeper');
    expect(nameAfter('The Lantern Keeper', 18)).toBe('The Lantern Keeper');
    expect(nameAfter('Lanternkeepersdaughter', 10)).toBe('Lanternkee');
    expect(nameAfter('  ')).toBe('Film night');
  });
});

describe('a playlist in any order', () => {
  it('has every video once, and leaves the list as it was [Q-365]', () => {
    const list = [1, 2, 3, 4, 5];
    const mixed = shuffled(list, () => 0);
    expect(mixed).not.toEqual(list);
    expect(mixed.toSorted()).toEqual(list);
    expect(list).toEqual([1, 2, 3, 4, 5]);
    expect(shuffled([])).toEqual([]);
  });
});
