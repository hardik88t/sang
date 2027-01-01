import { expect, it } from 'vitest';
import type { FilmHere, SavedFilm } from '../src/features/downloads/device.ts';
import { clearable, LOW, shortOf, sizeOf } from '../src/features/downloads/space.ts';

const NOW = 1e12;
const HOUR = 3600_000;
const film = (key: string, more: Partial<FilmHere> = {}): FilmHere => ({
  ...{ key, version: '1', film: { title: key, length: 60, poster: null, own: {} }, why: null },
  ...{ size: 100, have: [[0, 100]], bytes: 100, used: NOW - HOUR, kept: false, who: ['asha'], state: 'done' },
  ...{ speed: 0, tight: false, playing: false },
  ...more,
});
const names = (films: readonly FilmHere[]) => films.map(({ key }) => key);
const short = (films: FilmHere[], more: Partial<Parameters<typeof shortOf>[2]> = {}) =>
  shortOf(films as SavedFilm[], films, { who: 'asha', on: null, free: null, now: NOW, ...more });
const coming = { size: 500, state: 'saving', playing: true, tight: true } as const;

it('offers what was only watched apart from what was downloaded, the largest first', () => {
  const { watched, own } = clearable(
    [film('a'), film('b', { bytes: 300 }), film('c', { kept: true }), film('d', { kept: true, bytes: 200 })],
    null,
  );
  expect([names(watched), names(own)]).toEqual([
    ['b', 'a'],
    ['d', 'c'],
  ]);
  expect(sizeOf(watched)).toBe(400);
});

it('never offers the film that’s on, or one that somebody else here has too', () => {
  const films = [
    film('plays', { playing: true }),
    film('site'),
    film('both', { who: ['asha', 'ravi'] }),
    film('empty', { bytes: 0 }),
  ];
  const { watched, own } = clearable(films, 'site');
  expect([...watched, ...own]).toEqual([]);
});

it('speaks up when the film that plays doesn’t fit', () => {
  expect(short([film('big', coming), film('old', { kept: true })])).toBe('film');
  // It plays from its site, since nothing of it could be saved.
  const none = { bytes: 0, have: [], state: 'failed', why: 'full' } as const;
  expect(short([film('big', { ...none, used: NOW - 1000 }), film('old')])).toBe('film');
  expect(short([film('big', none), film('old')])).toBeNull();
  expect(short([film('big', none), film('old')], { on: 'big' })).toBe('film');
  expect(short([film('big', { ...none, kept: true }), film('old')])).toBe('downloads');
});

it('says nothing when nothing can go', () => {
  expect(short([film('big', coming)])).toBeNull();
  expect(short([film('big', coming), film('theirs', { who: ['asha', 'ravi'] })], { free: 0 })).toBeNull();
  // Only the download that doesn't fit: without it there's nothing to make space for.
  expect(short([film('big', { kept: true, state: 'failed', why: 'full' })])).toBeNull();
});

it('goes by how much is left where the device says so', () => {
  expect(short([film('old')], { free: LOW - 1 })).toBe('low');
  expect(short([film('old')], { free: LOW })).toBeNull();
  expect(short([film('old')])).toBeNull();
});
