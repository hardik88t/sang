import { describe, expect, it } from 'vitest';
import type { StoredCopy } from '@sang/core';
import { copyAge, copyStays, listCopies, peopleIn, shrinkWays, sizeLine, spaceBy, tidyLines } from './storage';

const H = 3_600_000;
const now = 1_000 * H;
const copy = (x: Partial<StoredCopy>): StoredCopy => ({ id: 'a', title: 'Film', private: false, kind: 'link', zip: null, size: 1e9, by: 'asha', trusted: false, state: 'ready', pct: 100, bytes: 1e9, created: now - 5 * H, expires: now + 19 * H, keep: 'auto', people: 1, playing: false, ...x });

describe('the storage page', () => {
  it('adds up the space for each person, biggest first', () => {
    expect(spaceBy([copy({ id: 'a', by: 'asha', bytes: 1e9 }), copy({ id: 'b', by: 'ravi', bytes: 3e9 }), copy({ id: 'c', by: 'asha', bytes: 1e9 })])).toEqual([
      { name: 'ravi', bytes: 3e9, count: 1 },
      { name: 'asha', bytes: 2e9, count: 2 },
    ]);
  });

  it('says the real size, and what a conversion holds meanwhile', () => {
    expect(sizeLine(copy({ size: 1.21e9, bytes: 2.4e9, state: 'converting' }))).toBe('1.2 GB · holds 2.4 GB for now');
    expect(sizeLine(copy({ size: 1e9, bytes: 1e9 }))).toBe('1 GB');
  });

  const list = [copy({ id: 'a', bytes: 3e9, created: 1 }), copy({ id: 'b', by: 'ravi', bytes: 1e9, created: 3, keep: 'month' }), copy({ id: 'c', by: null, bytes: 2e9, created: 2, keep: 'week' })];
  const ids = (o: Partial<Parameters<typeof listCopies>[1]>) => listCopies(list, { sort: 'new', by: null, pinned: false, ...o }).map((c) => c.id).join('');

  it('sorts by age, size and who added it', () => {
    expect([ids({}), ids({ sort: 'old' }), ids({ sort: 'big' }), ids({ sort: 'small' }), ids({ sort: 'person' })]).toEqual(['bca', 'acb', 'acb', 'bca', 'cab']);
  });
  it('shows one person’s, or only what’s pinned', () => {
    expect(ids({ by: 'ravi' })).toBe('b');
    expect(ids({ by: 'An account that’s gone' })).toBe('c');
    expect(ids({ pinned: true })).toBe('b');
    expect(peopleIn(list)).toEqual(['An account that’s gone', 'asha', 'ravi']);
  });
  it('says how old a copy is and when it goes', () => {
    expect(copyAge(copy({}), now)).toBe('5 hours old');
    expect(copyAge(copy({ created: now - 1000 }), now)).toBe('Just added');
    expect(copyStays(copy({}), now)).toBe('Goes in 19 hours');
    expect(copyStays(copy({ expires: now + 168 * H }), now)).toBe('Goes in 7 days');
    expect(copyStays(copy({ expires: null, keep: 'forever' }), now)).toBe('Kept forever');
    expect(copyStays(copy({ expires: now - 1 }), now)).toBe('Goes within the hour');
    expect(copyStays(copy({ expires: now - 1, playing: true }), now)).toBe('Goes after it’s watched');
    expect(copyStays(copy({ state: 'converting', pct: 40 }), now)).toBe('Converting · 40%');
    expect(copyStays(copy({ state: 'part' }), now)).toBe('Stopped partway · Goes in 19 hours');
  });
  it('shrinks any finished film, however small', () => {
    const ways = (x: Partial<StoredCopy>) => shrinkWays(copy(x)).map((w) => [w.height ?? w.to, Boolean(w.everywhere)]);
    const heights = [[720, false], [1080, false], [480, false], [720, true]];
    expect(ways({ size: 3e8 })).toEqual(heights);
    expect(ways({ size: 2.5e9 })).toEqual([...heights, [2, false]]);
    expect([ways({ state: 'converting' }), ways({ shrinking: 4 }), ways({ kind: 'zip' })]).toEqual([[], [], []]);
  });
  it('counts what a clean up takes, by kind', () => {
    const lines = tidyLines({ bytes: 6e9, items: [{ what: 'orphan', bytes: 1e9, title: null }, { what: 'expired', bytes: 2e9, title: 'A' }, { what: 'expired', bytes: 3e9, title: 'B' }] });
    expect(lines.map((l) => l.line)).toEqual(['2 copies past their time', '1 film in nobody’s Library']);
  });
});
