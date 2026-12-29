import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reset, Visitor } from './helpers.ts';
import { Internet, zipOf } from './internet.ts';

const { films, library, playlists } = routes;
const ZIP = 'https://files.example/My.Show.zip?token=secret';
const noise = (size: number, seed: number) => Uint8Array.from({ length: size }, (_, i) => (i * seed + (i >> 5)) & 255);
const [first, second] = [noise(50_000, 7), noise(30_000, 11)];

let net: Internet;
let ann: Visitor;
beforeEach(async () => {
  net = new Internet();
  const files = [
    { name: 'My Show/readme.txt', bytes: noise(100, 3) },
    { name: 'My Show/Episode 2.mp4', bytes: second, squeezed: true },
    { name: 'My Show/Episode 1.mkv', bytes: first },
    { name: '__MACOSX/My Show/._Episode 1.mkv', bytes: noise(100, 5) },
  ];
  net.zips.set(ZIP, await zipOf(files));
  ann = await new Visitor().signIn('ann');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const follow = async () => {
  const { playlists: made } = await ann.call(library.add, { links: [ZIP] });
  const id = made[0]?.id ?? '';
  const { videos } = await ann.call(library.videos, { in: id as 'mine' });
  return { id, videos, keys: videos.map((v) => v.key) as [string, string] };
};
const get = async (url: string, headers: Record<string, string> = {}, method = 'GET') => {
  // A player asks without a cookie: the address is enough.
  const answer = await new Visitor().fetch(method, new URL(url).pathname, undefined, headers);
  return { answer, bytes: new Uint8Array(await answer.arrayBuffer()) };
};

it('becomes a playlist of its films, and never gives its link away [Q-260, Q-261]', async () => {
  const { id, videos } = await follow();
  expect(videos.map((v) => [v.title, v.folder, v.site])).toEqual([
    ['Episode 1', 'My Show', 'zip'],
    ['Episode 2', 'My Show', 'zip'],
  ]);
  const list = await ann.call(playlists.get, { id });
  expect(list).toMatchObject({ name: 'My Show', follows: 'zip', videos: 2, source: { page: null, problem: null } });
  const video = await ann.call(library.video, { key: videos[0]?.key ?? '' });
  const film = await ann.call(films.open, { key: videos[0]?.key ?? '' });
  expect(JSON.stringify([list, videos, video, film])).not.toContain('files.example');
});

it('is known by what’s in it, also when its link doesn’t end in .zip [Q-259]', async () => {
  net.zips.set('https://files.example/download?id=5', net.zips.get(ZIP) as Uint8Array<ArrayBuffer>);
  const { playlists: made } = await ann.call(library.add, { links: ['https://files.example/download?id=5'] });
  expect(made).toMatchObject([{ follows: 'zip', videos: 2 }]);
});

it('plays a film straight out of the zip, from anywhere in it [Q-262, Q-271]', async () => {
  const { keys } = await follow();
  const film = await ann.call(films.open, { key: keys[0] });
  expect(film).toMatchObject({ kind: 'file', size: 50_000, mime: 'video/x-matroska', ready: 'check' });
  expect(film.expires).toBeGreaterThan(Date.now() + 5 * 3600_000);

  const whole = await get(film.url);
  expect([whole.answer.status, whole.answer.headers.get('content-length')]).toEqual([200, '50000']);
  expect(whole.bytes).toEqual(first);
  const some = await get(film.url, { range: 'bytes=40000-40099' });
  expect([some.answer.status, some.answer.headers.get('content-range')]).toEqual([206, 'bytes 40000-40099/50000']);
  expect(some.bytes).toEqual(first.slice(40_000, 40_100));
  const end = await get(film.url, { range: 'bytes=-10' });
  expect(end.bytes).toEqual(first.slice(-10));
  expect((await get(film.url, { range: 'bytes=50000-' })).answer.status).toBe(416);
  const etag = whole.answer.headers.get('etag') ?? '';
  expect((await get(film.url, { 'if-none-match': etag })).answer.status).toBe(304);
  const head = await get(film.url, {}, 'HEAD');
  expect([head.answer.status, head.answer.headers.get('accept-ranges'), head.bytes.length]).toEqual([200, 'bytes', 0]);
  // Where the film starts is remembered, so from then on a part costs one question.
  const before = net.asked.length;
  await get(film.url, { range: 'bytes=0-9' });
  expect(net.asked.length - before).toBe(1);
});

it('unpacks one that was squeezed, and hands out any part of it [Q-262]', async () => {
  const { keys } = await follow();
  const { url } = await ann.call(films.open, { key: keys[1] });
  const whole = await get(url);
  // Without its length a device can't save the film.
  expect([whole.answer.status, whole.answer.headers.get('content-length')]).toEqual([200, '30000']);
  expect(whole.bytes).toEqual(second);
  const part = async (range: string) => {
    const { answer, bytes } = await get(url, { range });
    expect([answer.status, answer.headers.get('content-length')]).toEqual([206, `${bytes.length}`]);
    return [answer.headers.get('content-range'), bytes];
  };
  expect(await part('bytes=0-')).toEqual(['bytes 0-29999/30000', second]);
  expect(await part('bytes=20000-')).toEqual(['bytes 20000-29999/30000', second.slice(20_000)]);
  expect(await part('bytes=12345-12444')).toEqual(['bytes 12345-12444/30000', second.slice(12_345, 12_445)]);
  expect(await part('bytes=-1')).toEqual(['bytes 29999-29999/30000', second.slice(-1)]);
});

it('refuses an address that is made up, and says when the zip is gone [Q-265]', async () => {
  const { id, keys } = await follow();
  const film = await ann.call(films.open, { key: keys[0] });
  expect((await get(`${film.url.slice(0, -3)}abc`)).answer.status).toBe(410);
  net.zips.delete(ZIP);
  net.links.set(ZIP, 403);
  expect((await get(film.url)).answer.status).toBe(404);
  expect(await ann.no(films.open, { key: keys[0], again: true })).toMatchObject({
    status: 404,
    text: 'That link doesn’t open. It may have expired',
  });
  expect((await ann.call(playlists.get, { id })).source?.problem).toMatch(/expired/);
});

it.each([
  ['isn’t a zip', new Uint8Array(500).fill(65), /isn’t a zip file/],
  ['has no videos', null, /no videos in that zip/],
])('says so when it %s', async (_, bytes, text) => {
  net.zips.set(ZIP, bytes ?? (await zipOf([{ name: 'a.txt', bytes: noise(10, 1) }])));
  const { playlists: made, problems } = await ann.call(library.add, { links: [ZIP] });
  expect(made).toEqual([]);
  expect(problems[0]?.text).toMatch(text);
});
