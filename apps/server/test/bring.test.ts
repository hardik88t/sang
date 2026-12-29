import { env } from 'cloudflare:workers';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanUp, putThings, type Things } from '../src/library/bring.ts';
import { reset, Visitor } from './helpers.ts';
import { driveId, Internet, youTubeId } from './internet.ts';

const { films, library, playlists } = routes;
let net: Internet;
let ann: Visitor;
let id: number;
beforeEach(async () => {
  net = new Internet();
  net.files.set('one', 5000);
  net.folders.set('show', ['a', 'b']);
  ann = await new Visitor().signIn('ann');
  id = (await env.DB.prepare("SELECT id FROM users WHERE username = 'ann'").first<{ id: number }>())?.id ?? 0;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const one = `drive:${driveId('one')}`;
const song = `yt:${youTubeId('song')}`;
const link = 'url:https://films.example/a.mp4';
const things: Things = {
  videos: [
    { key: one, title: 'Our holiday', level: 'public', addedAt: 1000 },
    { key: song, title: 'A song', level: 'public', addedAt: 3000 },
    { key: link, title: 'A film', level: 'unlisted', addedAt: 2000 },
    { key: 'url:https://zip.sang.invalid/x/1/a.mp4', title: 'From a zip', level: 'private', addedAt: 1 },
    { key: 'p2p:abc', title: 'From a PC', level: 'private', addedAt: 1 },
  ],
  playlists: [
    { name: 'Night', level: 'unlisted', videos: [link, one], hidden: [one] },
    { name: 'Night', level: 'private', videos: [song], hidden: [] },
    { name: 'Show', level: 'public', follows: { kind: 'drive_folder', ref: driveId('show') }, videos: [], hidden: [] },
    { name: 'Lost', level: 'public', follows: { kind: 'drive_folder', ref: driveId('lost') }, videos: [], hidden: [] },
  ],
  progress: [
    { key: one, position: 30, duration: 60, at: 5000 },
    { key: song, position: 200, duration: 200, at: 0 },
  ],
};
const google = {
  fetch: (url: string, init?: RequestInit) => fetch(url, init),
  key: 'k',
  referer: 'https://sang.test/',
};
const bring = () => putThings(env, id, things, google);
const everything = async () => {
  const { videos } = await ann.call(library.videos, { in: 'mine' });
  const lists = (await ann.call(playlists.list, {})).playlists;
  const inside = [];
  for (const list of lists)
    inside.push((await ann.call(library.videos, { in: list.id as 'mine' })).videos.map((v) => [v.title, v.hidden]));
  return { videos, lists, inside };
};

it('brings a Library, once, however often it’s asked [Q-255]', async () => {
  expect(await bring()).toEqual({ failed: 1 });
  const now = await everything();
  expect(now.videos.map((v) => [v.title, v.visibility, v.at, v.watched, v.when])).toEqual([
    ['A song', 'private', 0, true, 3000],
    ['A film', 'unlisted', 0, false, 2000],
    ['Our holiday', 'unlisted', 30, false, 1000],
  ]);
  expect(now.lists.map((l) => [l.name, l.visibility, l.follows])).toEqual([
    ['Night', 'unlisted', null],
    ['Night', 'private', null],
    ['Show', 'public', 'drive_folder'],
  ]);
  expect(now.inside).toEqual([
    [
      ['A film', false],
      ['Our holiday', true],
    ],
    [['A song', false]],
    [
      ['a', false],
      ['b', false],
    ],
  ]);
  expect((await ann.call(library.videos, { in: 'history' })).videos.map((v) => v.title)).toEqual(['Our holiday']);

  // What they do here afterwards stays when it's brought again.
  const [night] = now.lists;
  await ann.call(playlists.change, { id: night?.id ?? '', name: 'Renamed' });
  const holiday = now.videos.find((v) => v.title === 'Our holiday')?.key ?? '';
  await ann.call(library.change, { key: holiday, title: 'My name' });
  await ann.call(films.progress, { key: holiday, at: 45 });
  const before = await everything();
  await bring();
  expect(await everything()).toEqual(before);
});

it('asks a film’s site about it the first time it’s played', async () => {
  await bring();
  const { videos } = await everything();
  const key = videos.find((v) => v.title === 'Our holiday')?.key ?? '';
  expect(await ann.call(films.open, { key })).toMatchObject({
    title: 'Our holiday',
    version: 'md5-one-5000',
    size: 5000,
    ready: 'as-is',
  });
  // This link doesn't answer Sang, but it may answer the browser.
  const other = videos.find((v) => v.title === 'A film')?.key ?? '';
  expect(await ann.call(films.open, { key: other })).toMatchObject({ url: 'https://films.example/a.mp4', size: null });
});

it('keeps the names someone gave their videos to themselves, and finds the names of what they only watched', async () => {
  net.files.set('seen', 7000);
  const seen = `drive:${driveId('seen')}`;
  const gone = `drive:${driveId('gone')}`;
  things.progress.push(
    { key: seen, position: 5, duration: 60, at: 9000 },
    { key: gone, position: 5, duration: 60, at: 8000 },
  );
  await bring();
  expect((await ann.call(library.videos, { in: 'history' })).videos.map((v) => v.title)).toEqual([
    'seen',
    'Drive video',
    'Our holiday',
  ]);
  const { results } = await env.DB.prepare('SELECT title FROM videos WHERE ref = ?').bind(driveId('one')).all();
  expect(results).toEqual([{ title: 'Drive video' }]);
});

it('leaves no lists behind that nobody follows', async () => {
  await bring();
  await env.DB.prepare('DELETE FROM users').run();
  await cleanUp(env);
  const { n } = (await env.DB.prepare('SELECT count(*) AS n FROM sources').first<{ n: number }>()) ?? { n: -1 };
  expect(n).toBe(0);
});
