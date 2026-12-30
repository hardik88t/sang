import { afterEach, describe, expect, test } from 'vitest';
import { heard, locale, pieces, speak, t } from '../src/index.ts';

afterEach(() => speak('en'));

describe('what the page says', () => {
  test('is English until told otherwise, and in a language it has no words for', async () => {
    expect(t('Play')).toBe('Play');
    await speak('fr');
    expect(t('Play')).toBe('Play');
  });

  test('is Gujarati for gu and for gu-IN', async () => {
    await speak('gu-IN');
    expect(t('Play')).toBe('ચલાવો');
    expect(locale()).toBe('gu-IN');
  });

  test('fills the holes, and leaves braces in a name alone', async () => {
    expect(t('Close {name}?', { name: '{name} & Co' })).toBe('Close {name} & Co?');
    await speak('gu');
    expect(t('Close {name}?', { name: 'Movie night' })).toContain('Movie night');
  });

  test('comes in pieces for a name in bold', () => {
    expect(pieces('Close {name}?', { name: 7 })).toEqual(['Close ', 7, '?']);
  });
});

describe('what the server and the rooms say', () => {
  test('stays as it is in English', () => {
    expect(heard('Mira left')).toBe('Mira left');
  });

  test('is put in Gujarati with the names in it', async () => {
    await speak('gu');
    expect(heard('Sign in first')).not.toMatch(/[a-z]/);
    expect(heard('Mira left')).toMatch(/^Mira .*[\u0a80-\u0aff]/);
  });

  test('a film with a name like a sentence makes nobody leave', async () => {
    await speak('gu');
    expect(heard('The night Mira left')).toBe('The night Mira left');
  });

  test('says why in Gujarati too', async () => {
    await speak('gu');
    const said = heard(
      'Heat didn’t open, so it was left out. That YouTube video isn’t available: it may be private or removed.',
    );
    expect(said.replace('Heat', '').replace('YouTube', '')).not.toMatch(/[a-z]/i);
  });

  test('a text without words of ours stays as it came', async () => {
    await speak('gu');
    expect(heard('It plays on the page it came from')).toBe('It plays on the page it came from');
    expect(heard('Something else (12)')).toBe('Something else (12)');
  });
});
