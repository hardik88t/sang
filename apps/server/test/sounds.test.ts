import { env } from 'cloudflare:workers';
import { type PlayableFilm, routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { doChores } from '../src/kept/chores.ts';
import { clear } from '../src/kept/clean.ts';
import { SPACE } from '../src/kept/space.ts';
import { MOST } from '../src/library/sounds.ts';
import { eventually, pathOf, reset, Visitor } from './helpers.ts';
import { folderLink, Internet, youTubeLink } from './internet.ts';
import { add, files, keep, putOn, rows, settled } from './keeping.ts';

const { admin, films, library, playlists, sounds, storage } = routes;
const PIECE = 4 * 1024 * 1024;
const most = [SPACE.most, MOST.each, MOST.all] as const;

let net: Internet;
let ann: Visitor;
let ben: Visitor;
let boss: Visitor;
/** A YouTube video in Ann's Library. */
let key: string;
beforeEach(async () => {
  net = new Internet();
  [ann, ben, boss] = await Promise.all([
    new Visitor().signIn('ann'),
    new Visitor().signIn('ben'),
    new Visitor().signIn('boss', 'admin'),
  ]);
  key = await add(ann, youTubeLink('harbour'));
});
afterEach(async () => {
  [SPACE.most, MOST.each, MOST.all] = most;
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

/** What passes for a sound file: its first bytes are, and every other says where it is. */
function soundOf(size: number, starts: readonly number[] = [0xff, 0xfb]) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 997) bytes[i] = i % 251;
  bytes.set(starts);
  return bytes;
}
const send = (who: Visitor, id: string, n: number, bytes: Uint8Array) =>
  who.fetch('PUT', `/api/sounds/${id}/pieces/${n}`, bytes, { 'content-type': 'audio/evil' });
const said = async (answer: Response) => ((await answer.json()) as { error: { text: string } }).error.text;
/** Brings a sound file to a video, as the page does. */
async function bring(who: Visitor, to: string, name = 'Hindi.mp3', bytes = soundOf(5000)) {
  const { id, piece } = await who.call(sounds.add, { key: to, name, size: bytes.length });
  for (let n = 0; n * piece < bytes.length; n++) {
    const answer = await send(who, id, n, bytes.slice(n * piece, (n + 1) * piece));
    if (answer.status !== 204) throw new Error(await said(answer));
  }
  await who.call(sounds.done, { id });
  return id;
}
const audio = async (who: Visitor, more: object = {}): Promise<PlayableFilm['audio']> =>
  (await who.call(films.open, { key, ...more })).audio;
const urlOf = async (who: Visitor, more: object = {}) => (await audio(who, more))[0]?.url ?? expect.unreachable();
const get = async (url: string, headers: Record<string, string> = {}) => {
  const answer = await new Visitor().fetch('GET', pathOf(url), undefined, headers);
  return { status: answer.status, headers: answer.headers, bytes: new Uint8Array(await answer.arrayBuffer()) };
};

it('plays beside a YouTube video, any part of it, and is erased with it [Q-274]', async () => {
  const bytes = soundOf(PIECE + 1000);
  const id = await bring(ann, key, 'Harbour_Hindi.mp3', bytes);
  expect(await ann.call(sounds.get, { key })).toEqual({
    sounds: [{ id, label: 'Harbour Hindi', bytes: bytes.length, by: null }],
    add: 'yes',
  });
  const [track] = await audio(ann);
  expect(track).toMatchObject({ id, label: 'Harbour Hindi', language: 'hin' });
  const url = track?.url ?? '';
  const whole = await get(url);
  expect([whole.status, whole.headers.get('content-type')]).toEqual([200, 'audio/mpeg']);
  expect(whole.headers.get('x-content-type-options')).toBe('nosniff');
  expect(whole.bytes).toHaveLength(bytes.length);
  // Across the end of a piece.
  const some = await get(url, { range: `bytes=${PIECE - 500}-${PIECE + 499}` });
  expect([some.status, some.headers.get('content-range')]).toEqual([
    206,
    `bytes ${PIECE - 500}-${PIECE + 499}/${bytes.length}`,
  ]);
  expect(some.bytes.join()).toBe(bytes.slice(PIECE - 500, PIECE + 500).join());

  expect(await files()).toEqual([`sounds/${id}/00000`, `sounds/${id}/00001`]);
  await ann.call(library.remove, { keys: [key] });
  expect((await get(url)).status).toBe(410);
  await doChores(env, Date.now());
  expect(await files()).toEqual([]);
  expect(await rows('SELECT * FROM leaving')).toEqual([]);
});

it.each([
  ['m4a', [0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70], 'audio/mp4'],
  ['mp3', [0xff, 0xfb], 'audio/mpeg'],
  ['wav', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45], 'audio/wav'],
  ['ogg', [0x4f, 0x67, 0x67, 0x53], 'audio/ogg'],
  ['opus', [0x4f, 0x67, 0x67, 0x53], 'audio/ogg'],
  ['aac', [0xff, 0xf1], 'audio/aac'],
  ['flac', [0x66, 0x4c, 0x61, 0x43], 'audio/flac'],
])('takes %s, and says what it is by its bytes [Q-274]', async (kind, starts, type) => {
  await bring(ann, key, `English.${kind}`, soundOf(400, starts));
  expect((await get(await urlOf(ann))).headers.get('content-type')).toBe(type);
});

describe('what isn’t taken [Q-275]', () => {
  it('isn’t kept when it’s no sound, whatever it says', async () => {
    const page = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
    const { id } = await ann.call(sounds.add, { key, name: 'Hindi.mp3', size: page.length });
    const answer = await send(ann, id, 0, page);
    expect(answer.status).toBe(400);
    expect(await said(answer)).toBe('That isn’t a sound file Sang can play. Use mp3, m4a, wav, ogg, opus, aac or flac');
    expect(await files()).toEqual([]);
    expect((await ann.no(sounds.done, { id })).status).toBe(404);
  });

  it('is refused before any of it is sent when it’s too big', async () => {
    const no = await ann.no(sounds.add, { key, name: 'a.wav', size: 300e6 + 1 });
    expect(no).toEqual({
      status: 413,
      text: 'A sound track can be 300 MB at most. An m4a or mp3 is much smaller than a wav',
    });
    expect((await ann.no(sounds.add, { key, name: 'a.wav', size: 0 })).text).toBe('That file is empty');
  });

  it('says so in words on a Sang without storage, and the rest works [Q-425]', async () => {
    const bucket = env.FILMS;
    Object.assign(env, { FILMS: undefined });
    try {
      expect(await ann.call(sounds.get, { key })).toEqual({ sounds: [], add: 'off' });
      const no = await ann.no(sounds.add, { key, name: 'a.mp3', size: 10 });
      expect(no).toEqual({ status: 403, text: 'This Sang has nowhere to keep sound tracks' });
      expect(await audio(ann)).toEqual([]);
    } finally {
      Object.assign(env, { FILMS: bucket });
    }
  });

  it('isn’t heard when a piece is missing or the wrong size', async () => {
    const bytes = soundOf(PIECE + 10);
    const { id } = await ann.call(sounds.add, { key, name: 'a.mp3', size: bytes.length });
    expect((await send(ann, id, 0, bytes.slice(0, 100))).status).toBe(400);
    expect((await send(ann, id, 0, bytes)).status).toBe(400);
    expect((await send(ann, id, 1, bytes.slice(0, 9))).status).toBe(400);
    expect((await send(ann, id, 1, bytes.slice(0, 11))).status).toBe(400);
    for (const n of [2, -1, 1.5]) expect((await send(ann, id, n, bytes.slice(0, 10))).status, String(n)).toBe(400);
    expect((await send(ann, id, 0, bytes.slice(0, PIECE))).status).toBe(204);
    expect((await ann.no(sounds.done, { id })).text).toBe('Not all of the file got here. Add it again');
    expect((await ann.call(sounds.get, { key })).sounds).toEqual([]);
    expect((await send(ann, id, 1, bytes.slice(PIECE))).status).toBe(204);
    await ann.call(sounds.done, { id });
    expect((await ann.call(sounds.get, { key })).sounds).toHaveLength(1);
    // From then on it stays as it is.
    expect((await send(ann, id, 1, bytes.slice(PIECE))).status).toBe(404);
  });
});

describe('how much there may be', () => {
  it('is twenty for a video, also when they all come at once', async () => {
    const all = await Promise.all(
      Array.from({ length: 23 }, (_, n) => ann.raw(sounds.add, { key, name: `${n}.mp3`, size: 100 })),
    );
    expect(all.filter(({ status }) => status === 200)).toHaveLength(20);
    expect(all.find(({ status }) => status !== 200)).toMatchObject({
      status: 409,
      body: { error: { text: 'A video can have 20 sound tracks. Remove one first' } },
    });
  });

  it('is so much for one person', async () => {
    MOST.each = 3e6;
    await bring(ann, key, 'a.mp3', soundOf(2e6));
    const other = await add(ann, youTubeLink('tide'));
    expect((await ann.no(sounds.add, { key: other, name: 'b.mp3', size: 2e6 })).text).toBe(
      'Your sound tracks take 2 MB, and 3 MB is the most',
    );
  });

  it('is so much for everybody together, so it never takes all the films’ space', async () => {
    MOST.all = 3e6;
    await bring(ann, key, 'a.mp3', soundOf(2e6));
    await add(ben, youTubeLink('harbour'));
    expect(await ben.no(sounds.add, { key, name: 'b.mp3', size: 2e6 })).toEqual({
      status: 409,
      text: 'All the space for sound tracks is taken. Remove some you don’t need, or ask the others to',
    });
  });

  it('shares its space with the films Sang keeps, and never goes over it', async () => {
    const link = 'https://films.example/harbour.mp4';
    net.zips.set(link, soundOf(3e6, [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]));
    await keep(ann, await add(ann, link));
    await settled();
    SPACE.most = 10e6;
    await bring(ann, key, 'a.mp3', soundOf(2e6));
    // Four fifths is for those the admin doesn't trust.
    const no = await ann.no(sounds.add, { key, name: 'b.mp3', size: 4e6 });
    expect(no).toEqual({ status: 409, text: 'Sang’s storage is full. Ask the admin to make some room' });
    const seen = await boss.call(storage.look, {});
    expect(seen.sounds).toBe(2e6);
    expect(seen.used).toBeGreaterThanOrEqual(5e6);
    expect(seen.people).toEqual([{ name: 'ann', bytes: expect.any(Number), films: 1 }]);
    expect(seen.people[0]?.bytes).toBe(seen.used);
  });

  it('counts what never came for half an hour', async () => {
    const { id } = await ann.call(sounds.add, { key, name: 'a.mp3', size: PIECE + 5 });
    await send(ann, id, 0, soundOf(PIECE));
    await doChores(env, Date.now() + 29 * 60_000);
    expect(await files()).toHaveLength(1);
    await doChores(env, Date.now() + 31 * 60_000);
    await eventually(async () => !(await files()).length);
    expect(await rows('SELECT * FROM sounds')).toEqual([]);
  });

  it.each([0, 1])('leaves nothing of itself when it’s removed while piece %i is on its way', async (n) => {
    const { id } = await ann.call(sounds.add, { key, name: 'a.mp3', size: PIECE + 5 });
    const bucket = env.FILMS as R2Bucket;
    const put = bucket.put.bind(bucket);
    vi.spyOn(bucket, 'put').mockImplementationOnce(async (...what: Parameters<typeof put>) => {
      await ann.call(sounds.remove, { id });
      await eventually(async () => !(await rows('SELECT * FROM leaving')).length);
      return put(...what);
    });
    expect((await send(ann, id, n, soundOf(n ? 5 : PIECE))).status).toBe(404);
    expect(await files()).toEqual([]);
  });

  it('isn’t cleared away at night while it’s somebody’s', async () => {
    const id = await bring(ann, key);
    await env.FILMS?.put('sounds/nobodys/00000', 'left behind');
    vi.setSystemTime(Date.now() + 24 * 3600_000);
    await clear(env);
    expect(await files()).toEqual([`sounds/${id}/00000`]);
  });
});

describe('whose it is', () => {
  it('is added only by who has the video, and taken off only by who added it', async () => {
    expect((await ben.no(sounds.add, { key, name: 'a.mp3', size: 10 })).status).toBe(404);
    expect((await boss.no(sounds.get, { key })).status).toBe(404);
    await ann.call(library.change, { key, visibility: 'public' });
    const id = await bring(ann, key);
    for (const other of [ben, boss]) {
      expect(await other.call(sounds.get, { key })).toMatchObject({ sounds: [{ id, by: 'ann' }], add: 'no' });
      expect(await other.no(sounds.add, { key, name: 'a.mp3', size: 10 })).toEqual({
        status: 403,
        text: 'Put the video in your Library first',
      });
      expect((await other.no(sounds.remove, { id })).status).toBe(404);
    }
    const { id: half } = await ann.call(sounds.add, { key, name: 'b.mp3', size: 10 });
    expect((await send(ben, half, 0, soundOf(10))).status).toBe(404);
    expect((await ben.no(sounds.done, { id: half })).status).toBe(404);
    await ann.call(sounds.remove, { id });
    expect((await ann.no(sounds.remove, { id })).status).toBe(404);
    await eventually(async () => !(await files()).length);
  });

  it('is heard by those its owner shares the video with, until they take it back', async () => {
    await bring(ann, key);
    // Having the same video says nothing of who else has it.
    expect(await add(ben, youTubeLink('harbour'))).toBe(key);
    expect(await audio(ben)).toEqual([]);
    expect((await ben.call(sounds.get, { key })).sounds).toEqual([]);
    await ann.call(library.change, { key, visibility: 'public' });
    const url = await urlOf(ben);
    expect((await get(url)).status).toBe(200);
    await ann.call(library.change, { key, visibility: 'private' });
    expect((await get(url)).status).toBe(410);
    expect(await audio(ben)).toEqual([]);
  });

  it('is heard by everyone in the room its owner puts the video on in [Q-276]', async () => {
    await bring(ann, key);
    const { id: room } = await ann.room('Film night', { visibility: 'public' });
    const seat = await ann.enter(room);
    const here = await ben.enter(room);
    await here.wait('welcome');
    await putOn(room, seat, key);
    const url = await urlOf(ben, { room });
    expect((await get(url)).status).toBe(200);
    // Having the video themselves changes nothing, unless they aren't in the room.
    for (const who of [ben, boss]) await add(who, youTubeLink('harbour'));
    expect(await audio(ben, { room })).toHaveLength(1);
    expect(await audio(boss, { room })).toEqual([]);
  });

  it('isn’t passed on in a room by someone it was only shared with', async () => {
    const cat = await new Visitor().signIn('cat');
    await add(cat, youTubeLink('harbour'));
    await bring(cat, key, 'Cat.mp3');
    await cat.call(library.change, { key, visibility: 'unlisted' });
    const { share } = await cat.call(library.video, { key });
    await ann.call(library.open, { share: share ?? '' });
    await bring(ann, key, 'Ann.mp3');
    const { id: room } = await ann.room('Film night', { visibility: 'public' });
    const seat = await ann.enter(room);
    const here = await ben.enter(room);
    await here.wait('welcome');
    await putOn(room, seat, key);
    const heard = async (who: Visitor) => (await audio(who, { room })).map(({ label }) => label);
    expect(await heard(ann)).toEqual(['Ann', 'Cat']);
    expect(await heard(ben)).toEqual(['Ann']);
    // Nor does having the video too change that.
    await add(ben, youTubeLink('harbour'));
    expect(await heard(ben)).toEqual(['Ann']);
  });

  it('stops with the sign-in it was made for', async () => {
    await bring(ann, key);
    const url = await urlOf(ann);
    await ann.call(routes.auth.signOut, {});
    expect((await get(url)).status).toBe(410);
  });

  it('goes with its owner’s account', async () => {
    await bring(ann, key);
    const people = await boss.call(admin.people, {});
    const id = people.people.find(({ username }) => username === 'ann')?.id ?? 0;
    await boss.call(admin.removePerson, { id: String(id) });
    await doChores(env, Date.now());
    expect(await files()).toEqual([]);
  });
});

it('puts a video from a folder they follow in their Library [Q-276]', async () => {
  net.folders.set('show', ['Pilot']);
  const got = await ann.call(library.add, { links: [folderLink('show')] });
  const list = got.playlists[0]?.id ?? '';
  const [pilot] = (await ann.call(library.videos, { in: list as 'mine' })).videos;
  key = pilot?.key ?? '';
  expect(pilot).toMatchObject({ title: 'Pilot', mine: false });
  expect(await ann.call(sounds.get, { key })).toEqual({ sounds: [], add: 'yes' });
  await bring(ann, key);
  expect((await ann.call(library.video, { key })).mine).toBe(true);
  // Whoever sees the playlist hears it too.
  await ann.call(playlists.change, { id: list, visibility: 'public' });
  expect(await audio(ben)).toHaveLength(1);
});
