import { describe, expect, it } from 'vitest';
import { fractionOf, isWatched, resumeAt } from '../watched';

describe('watched', () => {
  it('counts 90% and more as watched', () => {
    expect(isWatched(0.89)).toBe(false);
    expect(isWatched(0.9)).toBe(true);
    expect(isWatched(1)).toBe(true);
  });
  it('reads how far you got from the server list', () => {
    const p = { 'yt:a': [45, 90], 'yt:b': [500, 90], 'yt:c': [5, 0] } as const;
    expect(fractionOf(p, 'yt:a')).toBe(0.5);
    expect(fractionOf(p, 'yt:b')).toBe(1);
    expect(fractionOf(p, 'yt:c')).toBe(0);
    expect(fractionOf(p, 'nope')).toBe(0);
    expect(fractionOf(undefined, 'yt:a')).toBe(0);
  });
  it('starts again a video watched to its end, and carries on any other', () => {
    expect(resumeAt(600, 600)).toBeUndefined();
    expect(resumeAt(596, 600)).toBeUndefined();
    expect(resumeAt(300, 600)).toBe(300);
    expect(resumeAt(300, null)).toBe(300);
    expect(resumeAt(undefined, 600)).toBeUndefined();
  });
});
