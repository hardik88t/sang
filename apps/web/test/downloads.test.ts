import type { VideoCard } from '@sang/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type FilmHere, mine, type SavedFilm } from '../src/features/downloads/device.ts';
import { listDownload } from '../src/features/downloads/many.ts';
import { downloadLine } from '../src/features/downloads/menu.ts';
import { downloadsOf, jobOf } from '../src/features/downloads/shown.ts';
import { fileName } from '../src/features/downloads/toFile.ts';
import { comingWords } from '../src/features/downloads/total.ts';
import { type FilmInfo, isOpened, joined, type KnownFilm, without } from '../src/features/downloads/wire.ts';

vi.mock('@/app/native.ts', () => ({ native: () => ({ films: null }) }));

const DAY = 24 * 3600_000;
const NOW = 100 * DAY;
const nothing = { keep: () => {}, pause: () => {} };
const saved = (key: string, more: Partial<FilmHere> = {}): FilmHere => ({
  ...{ key, version: '1', film: { title: `About ${key}`, length: 60, poster: null, own: {} }, why: null },
  ...{ size: 100, have: [[0, 100]], bytes: 100, used: NOW, kept: true, who: ['asha'], state: 'done' },
  ...{ speed: 0, tight: false, playing: false },
  ...more,
});
const card = (key: string, more: Partial<VideoCard> = {}) =>
  ({
    key,
    title: `Now ${key}`,
    length: 60,
    at: 0,
    watched: false,
    site: 'link',
    closed: false,
    within: [],
    ...more,
  }) as VideoCard;
const page = (films: FilmHere[], more: Partial<Parameters<typeof downloadsOf>[0]> = {}) =>
  downloadsOf({
    ...{ films, all: films as SavedFilm[], cards: new Map(), free: null, tidy: true, now: NOW, acts: () => nothing },
    ...more,
  });

beforeEach(() => {
  vi.stubGlobal('window', { BroadcastChannel: class {} });
  vi.stubGlobal('navigator', { serviceWorker: {}, locks: {}, storage: { getDirectory: () => {} } });
});

it('says how long each film stays', () => {
  const subs = (films: FilmHere[], tidy = true) => page(films, { tidy }).here.map(({ sub }) => sub);
  const seen = (days: number) => saved(`${days}`, { kept: false, used: NOW - days * DAY });
  expect(subs([saved('a')])).toEqual(['Stays until you delete it · 100 B']);
  expect(subs([seen(0), seen(3.5), seen(6.5)])).toEqual([
    'Goes in 7 days if you don’t watch it · 100 B',
    'Goes in 4 days if you don’t watch it · 100 B',
    'Goes today · 100 B',
  ]);
  expect(subs([seen(3)], false)).toEqual(['Saved while you watched · 100 B']);
});

it('puts what comes now first, then the one that was asked for first', () => {
  const films = [
    saved('third', { state: 'waiting', used: 3 }),
    saved('second', { state: 'waiting', used: 2 }),
    saved('first', { state: 'saving', used: 4, bytes: 25, speed: 1 }),
    saved('stopped', { state: 'paused', bytes: 50 }),
  ];
  const { running, part, here } = page(films);
  expect(running.map(({ film }) => film.id)).toEqual(['first', 'second', 'third']);
  expect(running[0]?.job).toMatchObject({ doing: 'Downloading', part: 0.25, partly: expect.stringMatching(/left$/) });
  expect(part.map(({ film, job }) => [film.id, job.doing])).toEqual([['stopped', 'Paused']]);
  expect(here).toEqual([]);
});

it('shows a film as the Library has it now, or as it was when it has left Sang', () => {
  const cards = new Map([
    ['a', card('a')],
    ['b', card('b', { closed: true })],
  ]);
  const titles = page([saved('a'), saved('b'), saved('c')], { cards }).here.map(({ title }) => title);
  expect(titles).toEqual(['Now a', 'About b', 'About c']);
});

it('tells of other people’s films only how much space they take', () => {
  const others = saved('x', { who: ['ravi'], have: [[0, 70]], bytes: 70 });
  expect(page([saved('a')], { all: [saved('a'), others] })).toMatchObject({ used: 100, others: 70 });
});

it('says why a film stopped, and lets it try again unless its site never will', () => {
  expect(jobOf(saved('a', { state: 'failed', why: 'full' }), nothing)).toMatchObject({
    ...{ state: 'failed', why: expect.stringContaining('full'), onRetry: expect.any(Function) },
  });
  expect(jobOf(saved('a', { state: 'failed', why: 'closed' }), nothing).onRetry).toBeUndefined();
});

it('offers one thing at a time, and nothing once a film is here to stay', () => {
  const label = (here?: Parameters<typeof downloadLine>[1]) => {
    const line = downloadLine(card('a'), here);
    return line ? line.label : null;
  };
  expect(label()).toBe('Download');
  expect(label('saving')).toBe('Pause the download');
  expect(label('paused')).toBe('Carry on downloading');
  expect(label('done')).toBe('Keep on this device');
  expect(label('kept')).toBeNull();
});

it('offers a playlist when something in it can be downloaded, and stops what is coming', () => {
  const list = { id: 'list' };
  expect(listDownload(list, [card('a', { site: 'youtube' }), card('b', { closed: true })], {})).toBeNull();
  expect(listDownload(list, [card('a')], { a: 'kept' })).toMatchObject({ label: 'Download', coming: false });
  expect(listDownload(list, [card('a'), card('b')], { a: 'saving', b: 'waiting' })).toMatchObject({
    ...{ label: 'Stop downloading (2)', coming: true },
  });
});

describe('on a device that several people share', () => {
  const own = (title: string) => ({ title, at: 9, audio: [] });
  const info = (of: FilmInfo['own']) =>
    ({ title: 'Harbour', length: 60, poster: null, captions: [], own: of }) as unknown as FilmInfo;
  const card = (who: string, title: string) => ({ length: 60, poster: null, own: { [who]: { title } } });
  const names = (film: KnownFilm) => {
    const all = [{ ...saved('a'), film, who: ['asha', 'ravi', 'noor'] }];
    return ['asha', 'ravi', 'noor', 'leo'].map((who) => mine(all, who).map((one) => one.film?.title));
  };

  it('a film has the name each of them gave it, and nobody else’s', () => {
    const waiting = joined(card('asha', 'Our holiday'), card('ravi', 'The harbour'));
    expect(names(waiting)).toEqual([['Our holiday'], ['The harbour'], ['A video'], []]);
    const opened = joined(waiting, info({ ravi: own('Harbour') }));
    expect(names(opened)).toEqual([['Our holiday'], ['Harbour'], ['Harbour'], []]);
  });

  it('a list that asks for a film again leaves what it was to each of them', () => {
    const film = joined(info({ asha: own('Our holiday'), ravi: own('Harbour') }), card('ravi', 'The harbour'));
    expect(isOpened(film)).toBe(true);
    expect(film.own).toEqual({ asha: own('Our holiday'), ravi: own('The harbour') });
  });

  it('nothing of theirs is left when they delete it', () => {
    const film = info({ asha: own('Our holiday'), ravi: own('Harbour') });
    expect(without(film, 'asha')).toEqual(info({ ravi: own('Harbour') }));
  });
});

it('gives a file a name that every system takes', () => {
  expect(fileName('Harbour', 'video/mp4')).toBe('Harbour.mp4');
  expect(fileName('Part 1/2: "The end"?', 'video/x-matroska')).toBe('Part 1 2 The end.mkv');
  expect(fileName('.hidden. ', 'video/webm')).toBe('hidden.webm');
  expect(fileName('???', '')).toBe('Film.mp4');
  expect(fileName('x'.repeat(300), 'video/mp4')).toHaveLength(124);
});

it('says how much a whole playlist takes, and when that’s more than there is [Q-336]', () => {
  const films = (...sizes: (number | null)[]) => sizes.map((size) => ({ size }));
  expect(comingWords(films(4e9, 1.2e9), 20e9)).toBe('2 films are coming, 5.2 GB');
  expect(comingWords(films(4e9, null, 1.2e9), null)).toBe('3 films are coming, at least 5.2 GB');
  expect(comingWords(films(null), 20e9)).toBe('One film is coming');
  expect(comingWords(films(4e9, 9e9), 2.5e9)).toBe(
    '2 films are coming, 13 GB. This device has 2.5 GB left, so not all of it fits',
  );
  expect(downloadLine({ key: 'a', title: 'A', size: 4e9 }, undefined)).toMatchObject({
    note: '4 GB, to watch without internet, in Sang',
  });
});
