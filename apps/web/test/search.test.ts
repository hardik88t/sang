import { describe, expect, it } from 'vitest';
import { linkIn, matcher, ownLink, shared } from '../src/screens/search/match.ts';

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
    // The word of an invite or a sign-in link is after the #.
    expect(ownLink('https://sang.example/invite#abc', here)).toBe('/invite#abc');
    expect(ownLink('https://sang.example/signin#abc', here)).toBe('/signin#abc');
    for (const other of [
      'https://sang.example/',
      'https://sang.example/invite',
      'https://else.example/r/abc',
      'https://sang.example.evil.example/r/x',
      'friday',
      '//sang.example/r/x',
    ])
      expect(ownLink(other, here), other).toBe(null);
  });
  it('finds the link in pasted text [Q-382]', () => {
    expect(linkIn('look: https://example.com/a.mp4 now')).toBe('https://example.com/a.mp4');
    expect(linkIn('no link here')).toBeNull();
  });
  it('takes the link from wherever another app put it', () => {
    const link = 'https://films.example/moon.mp4';
    expect(shared({ title: 'Copper Moon', url: link })).toBe(link);
    expect(shared({ title: 'Copper Moon', text: `Copper Moon ${link}` })).toBe(link);
    expect(shared({ title: `Copper Moon ${link}`, text: 'watch this' })).toBe(link);
    expect(shared({ title: 'Copper Moon' })).toBe('Copper Moon');
    expect(shared({})).toBe('');
  });
});
