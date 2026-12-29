import { describe, expect, it } from 'vitest';
import { matcher, ownLink } from '../src/screens/search/match.ts';

describe('search', () => {
  it('finds the words in any order, without accents or capitals', () => {
    expect(matcher('keeper lant')('The Lantern Keeper')).toBe(true);
    expect(matcher('amelie')('Amélie')).toBe(true);
    expect(matcher('Friday mira')('Friday night', 'mira, leo')).toBe(true);
    expect(matcher('friday theo')('Friday night', 'mira, leo')).toBe(false);
    expect(matcher('  ')('anything')).toBe(true);
  });
  it('knows a link to this Sang, and nobody else’s', () => {
    const here = 'https://sang.example';
    expect(ownLink(' https://sang.example/r/friday-night-abc?t=5 ', here)).toBe('/r/friday-night-abc?t=5');
    expect(ownLink('https://sang.example/invite/abc', here)).toBe('/invite/abc');
    for (const other of [
      'https://sang.example/',
      'https://else.example/r/abc',
      'https://sang.example.evil.example/r/x',
      'friday',
      '//sang.example/r/x',
    ])
      expect(ownLink(other, here), other).toBe(null);
  });
});
