import type { VideoCard } from '@sang/protocol';
import { beforeEach, expect, it, vi } from 'vitest';
import { readView } from '../src/features/library/address.ts';
import { kindOf, linksIn, momentIn } from '../src/features/library/pasted.ts';
import { EVERYTHING, libraryAt, roomWith, watchAt } from '../src/features/library/places.ts';
import { playlistFrom } from '../src/features/library/playlistFrom.ts';
import { filmView, filmViews } from '../src/features/library/view.ts';

const LIST = `PL${'a'.repeat(32)}`;
const VIDEO = 'dQw4w9WgXcQ';
const card = (more: Partial<VideoCard> = {}): VideoCard => ({
  key: 'a'.repeat(16),
  title: 'Harbour lights',
  size: null,
  site: 'drive',
  thumb: null,
  length: 60,
  at: 0,
  watched: false,
  failing: false,
  closed: false,
  mine: true,
  by: null,
  visibility: 'private',
  when: 0,
  folder: null,
  within: [],
  hidden: false,
  ...more,
});
beforeEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal('location', { origin: 'https://sang.test' });
});

it('says what a pasted text is, and offers the playlist a video was opened from [Q-360] [Q-361]', () => {
  const both = `https://www.youtube.com/watch?v=${VIDEO}&list=${LIST}&t=1m5s`;
  expect(kindOf(both)).toBe('youtube-both');
  expect(kindOf(`https://www.youtube.com/watch?v=${VIDEO}&list=WL`)).toBe('youtube');
  expect(kindOf('https://films.example/a.mp4 and https://films.example/b.mp4')).toBe('many');
  expect(kindOf('just words')).toBeNull();
  // Somewhere in Sang is never asked about: a sign-in link has a secret word in it.
  expect(kindOf('https://sang.test/signin#word')).toBe('sang');
  expect(kindOf('https://sang.test/r/abc')).toBe('sang');
  expect(linksIn(both, true)).toEqual([`https://www.youtube.com/playlist?list=${LIST}`]);
  expect(linksIn(both, false)).toEqual([both]);
  expect(momentIn(both)).toBe(65);
});

it('writes a page of the Library in one way, and reads back whatever was written', () => {
  expect(libraryAt({})).toBe('/library');
  expect(libraryAt(EVERYTHING)).toBe('/library');
  for (const q of ['monsoon', '12', 'true', 'a & b', '"quoted"', '1e5']) {
    const view = { ...EVERYTHING, tab: 'videos', loose: true, q } as const;
    const search = new URL(libraryAt(view), 'https://sang.test').searchParams;
    // As the router reads it: what looks like a value is one.
    const read = Object.fromEntries(Array.from(search, ([name, value]) => [name, parsed(value)]));
    expect(readView(read)).toEqual(view);
  }
  expect(readView({ tab: 'nowhere', sort: 5, q: undefined })).toEqual(EVERYTHING);
});
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

it('writes where to watch', () => {
  expect(watchAt('k')).toBe('/watch/k');
  expect(watchAt('k', { list: 'p', shuffle: true, at: 61.8 })).toBe('/watch/k?list=p&shuffle=yes&at=61');
  expect(watchAt('k', { at: 0 })).toBe('/watch/k?at=0');
  expect(roomWith('r', { add: 'k' })).toBe('/r/r?add=k');
  expect(roomWith('r', { playlist: 'p' })).toBe('/r/r?playlist=p');
});

it('says what matters about a video, and only once', () => {
  expect(filmView(card()).sub).toBe('Google Drive');
  expect(filmView(card({ visibility: 'unlisted' })).sub).toBe('Google Drive · Unlisted');
  expect(filmView(card({ visibility: 'unlisted' }), { place: { list: 'p' } }).sub).toBe('Google Drive');
  expect(filmView(card({ mine: false, by: 'ravi', visibility: 'public', site: 'youtube' })).sub).toBe(
    'Shared by ravi · YouTube',
  );
  expect(filmView(card({ folder: 'Season 2', hidden: true })).sub).toBe('Hidden · Season 2');
  expect(filmView(card({ within: ['Friday films'] })).sub).toBe('In Friday films · Google Drive');
  expect(filmView(card({ within: ['Friday films', 'Old ones', 'Short ones'] })).sub).toBe(
    'In Friday films and 2 more · Google Drive',
  );
  expect(filmView(card(), { here: 'saving' }).sub).toBe('Downloading · Google Drive');
  expect(filmView(card(), { here: 'kept' })).toMatchObject({ sub: 'Google Drive', here: true });
  expect(filmView(card({ failing: true })).trouble).toBe('It didn’t open the last time');
  expect(filmView(card({ failing: true, closed: true })).trouble).toBe('You can’t open it any more');
});

it('gives a video that says the same as before as the same object, so a long list draws only what changed', () => {
  const views = filmViews('friday');
  const [one, two, three] = [card({ key: 'one' }), card({ key: 'two' }), card({ key: 'three' })];
  const before = views([one, two, three], {});
  expect(before[0]).toMatchObject({ id: 'one', href: expect.stringContaining('friday') });
  const after = views([three, one, { ...two, watched: true }], { one: 'kept' });
  expect(after.map(({ id, watched, here }) => [id, watched, here])).toEqual([
    ['three', false, false],
    ['one', false, true],
    ['two', true, false],
  ]);
  expect(after[0]).toBe(before[2]);
  expect(views([three, one], { one: 'kept' })).toEqual([after[0], after[1]]);
});

it('gives a playlist from one video on, page by page, without the hidden ones [Q-362] [Q-363]', async () => {
  const key = (n: number) => String(n).padStart(16, '0');
  const pages = [
    [card({ key: key(1) }), card({ key: key(2) })],
    [card({ key: key(3) }), card({ key: key(4), hidden: true }), card({ key: key(5) })],
    [card({ key: key(6), closed: true }), card({ key: key(7) })],
  ];
  vi.stubGlobal('fetch', async (address: string) => {
    const at = Number(new URL(address, 'https://sang.test').searchParams.get('cursor') ?? 0);
    return Response.json({ videos: pages[at], next: at + 1 < pages.length ? String(at + 1) : null, total: null });
  });
  const read = async (from?: string) => {
    const all: string[][] = [];
    for await (const videos of playlistFrom('p'.repeat(16), from)) all.push(videos.map((video) => video.key));
    return all;
  };
  expect(await read(key(3))).toEqual([[key(3), key(5)], [key(7)]]);
  expect(await read()).toEqual([[key(1), key(2)], [key(3), key(5)], [key(7)]]);
  // Whoever chose a hidden one gets it.
  expect((await read(key(4)))[0]).toEqual([key(4), key(5)]);
});
