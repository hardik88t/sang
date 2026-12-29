import { env } from 'cloudflare:workers';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { doChores } from '../src/kept/chores.ts';
import { SPACE } from '../src/kept/space.ts';
import { eventually, reset, Visitor } from './helpers.ts';
import { driveLink, filmOf, Internet, youTubeLink, zipOf } from './internet.ts';
import { add, files, keep, MB, putOn, rows, until } from './keeping.ts';

const { admin, films, kept, library, playlists, rooms } = routes;
const LINK = 'https://films.example/harbour.mp4';
const OTHER = 'https://elsewhere.example/copy-of-harbour.mp4';
const film = filmOf(17 * MB + 123);
const ALL = SPACE.most;

let net: Internet;
let ann: Visitor;
let ben: Visitor;
let boss: Visitor;
beforeEach(async () => {
  net = new Internet();
  net.zips.set(LINK, film);
  [ann, ben, boss] = await Promise.all([
    new Visitor().signIn('ann'),
    new Visitor().signIn('ben'),
    new Visitor().signIn('boss', 'admin'),
  ]);
});
afterEach(async () => {
  SPACE.most = ALL;
  vi.restoreAllMocks();
  await reset();
});

const get = async (url: string, headers: Record<string, string> = {}) => {
  const answer = await new Visitor().fetch('GET', new URL(url).pathname, undefined, headers);
  return { status: answer.status, headers: answer.headers, bytes: new Uint8Array(await answer.arrayBuffer()) };
};
/** Two films in one line each: comparing them byte by byte takes seconds. */
const print = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).join();

it('plays from Sang’s own copy, any part of it, when its link is dead [Q-186, Q-176]', async () => {
  const key = await add(ann, LINK);
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'none', why: null, work: null });
  const asked = await ann.call(kept.keep, { key });
  expect(asked).toMatchObject({ state: 'coming', mine: true });
  expect(await until(ann, key, 'ready')).toMatchObject({ bytes: film.length, work: null });

  net.zips.clear();
  const open = await ann.call(films.open, { key, again: true });
  expect(open).toMatchObject({ kind: 'file', size: film.length, mime: 'video/mp4', ready: 'as-is' });
  expect(open.url).toContain('/media/');
  const whole = await get(open.url);
  expect([whole.status, whole.headers.get('content-length')]).toEqual([200, String(film.length)]);
  expect(await print(whole.bytes)).toBe(await print(film));
  // Across the end of one of the objects it's kept as.
  // A stranger's bytes are never a script or a page.
  expect(whole.headers.get('x-content-type-options')).toBe('nosniff');
  const some = await get(open.url, { range: `bytes=${8 * MB - 50}-${8 * MB + 49}` });
  expect([some.status, some.headers.get('content-range')]).toEqual([
    206,
    `bytes ${8 * MB - 50}-${8 * MB + 49}/${film.length}`,
  ]);
  expect(some.bytes).toEqual(film.slice(8 * MB - 50, 8 * MB + 50));
  expect((await get(open.url, { range: `bytes=${film.length}-` })).status).toBe(416);

  // Its key alone opens nothing for someone it isn't shared with.
  for (const route of [kept.get, kept.keep, kept.remove, films.open])
    expect((await ben.no(route, { key })).status).toBe(404);
});

it('leaves a film alone that plays from its own link, whoever opens it [Q-179, Q-184]', async () => {
  net.files.set('Harbour', 5000);
  const room = await ann.room();
  for (const link of [LINK, driveLink('Harbour')]) {
    const key = await add(ann, link, { visibility: 'public' });
    for (const who of [ann, ben, boss]) {
      await who.call(films.open, { key });
      await who.call(films.open, { key, again: true });
    }
    const seat = await ann.enter(room.id);
    await putOn(room.id, seat, key);
    expect(await ben.call(kept.get, { key })).toMatchObject({ state: 'none' });
  }
  expect([await files(), await rows('SELECT id FROM film_jobs')]).toEqual([[], []]);
});

it('keeps the same film once, by whatever link it comes [Q-178]', async () => {
  net.zips.set(OTHER, film);
  const [one, two] = [await add(ann, LINK), await add(ben, OTHER)];
  await Promise.all([ann.call(kept.keep, { key: one }), ben.call(kept.keep, { key: two })]);
  await until(ann, one, 'ready');
  await until(ben, two, 'ready');
  expect(await rows('SELECT id FROM kept')).toHaveLength(1);
  await eventually(async () => (await files()).length === 3, 'one film’s files');
  net.zips.clear();
  for (const [who, key] of [
    [ann, one],
    [ben, two],
  ] as const)
    expect((await get((await who.call(films.open, { key })).url)).bytes.length).toBe(film.length);
});

it('isn’t the same film when only its size and its start are [Q-178]', async () => {
  const like = film.slice();
  like.fill(1, 9 * MB);
  net.zips.set(OTHER, like);
  const [one, two] = [await add(ann, LINK), await add(ben, OTHER)];
  await keep(ann, one);
  await keep(ben, two);
  const { bytes } = await get((await ben.call(films.open, { key: two })).url);
  expect(await print(bytes)).toBe(await print(like));
});

it('doesn’t keep what it can’t, and says why [Q-189]', async () => {
  const tube = await add(ann, youTubeLink('song'));
  expect(await ann.call(kept.get, { key: tube })).toMatchObject({
    state: 'never',
    why: 'YouTube doesn’t let its videos be saved',
  });
  expect((await ann.no(kept.keep, { key: tube })).status).toBe(400);

  const page = await add(ann, 'https://films.example/film.mp4', { anyway: true });
  net.zips.set('https://films.example/film.mp4', new TextEncoder().encode('<!doctype html><title>Film</title>'));
  await ann.call(kept.keep, { key: page });
  expect(await until(ann, page, 'failed')).toMatchObject({ why: 'The link doesn’t send a video', work: null });
  expect(await files()).toEqual([]);
  // Asked again, it starts anew.
  net.zips.set('https://films.example/film.mp4', film);
  await keep(ann, page);
});

it('is asked for by anyone in the room the film is on in [Q-190]', async () => {
  net.files.set('Harbour', film.length);
  net.zips.set('Harbour', film);
  const key = await add(ann, driveLink('Harbour'));
  await ann.call(library.change, { key, title: 'Ann’s name for it' });
  const room = await ann.room();
  const [host, guest] = [await ann.enter(room.id), await ben.enter(room.id)];
  await putOn(room.id, host, key);
  await guest.wait('pb.film', (m) => m.film?.key === key);
  expect((await ben.no(kept.keep, { key })).status).toBe(404);
  await ben.call(kept.keep, { key, room: room.id });
  const now = await until(ben, key, 'ready', { room: room.id });
  expect(now.mine).toBe(true);
  // It's the same file, so nobody has to load it again, and what's on a device stays good.
  const open = await ben.call(films.open, { key, room: room.id });
  expect(open.version).toBe(`md5-Harbour-${film.length}`);
  expect(open.url).toContain('/media/');
  expect((await get(open.url, { range: 'bytes=0-99' })).bytes).toEqual(film.slice(0, 100));
  expect(guest.heard.filter((m) => m.t === 'pb.film').at(-1)?.film?.title).toBe('Ann’s name for it');
});

it('moves a room to the copy, and back to the link when the copy is deleted', async () => {
  net.links.set('https://films.example/unsaid.mp4', 200);
  const key = await add(ann, 'https://films.example/unsaid.mp4');
  net.zips.set('https://films.example/unsaid.mp4', film);
  const room = await ann.room();
  const seat = await ann.enter(room.id);
  const before = await putOn(room.id, seat, key);
  // The room's card shows the film to whoever sees the room, and its key only to those inside.
  const card = (await ann.call(rooms.list, {})).rooms[0];
  expect(card?.film).toEqual({ title: 'unsaid', thumb: null, playing: true });
  await keep(ann, key);
  const { film: after } = await seat.wait('pb.film', (m) => Boolean(m.film && m.film.version !== before?.version));
  expect((await ann.call(films.open, { key, room: room.id })).version).toBe(after?.version);
  await ann.call(kept.remove, { key });
  await seat.wait('pb.film', (m) => m.film?.version === before?.version);
});

it('is deleted by who asked for it or by the admin, with its files, and then plays from its link again', async () => {
  const key = await add(ann, LINK, { visibility: 'public' });
  await keep(ann, key);
  const { url } = await ann.call(films.open, { key });
  expect((await ben.no(kept.remove, { key })).status).toBe(403);
  expect((await ben.call(kept.get, { key })).mine).toBe(false);
  expect(await ann.call(kept.remove, { key })).toMatchObject({ state: 'none' });
  expect([await files(), await rows('SELECT * FROM kept'), await rows('SELECT * FROM leaving')]).toEqual([[], [], []]);
  expect((await get(url)).status).toBe(410);
  expect((await ann.call(films.open, { key })).url).toBe(LINK);

  await keep(ben, key);
  expect(await boss.call(kept.remove, { key })).toMatchObject({ state: 'none' });
});

it('stops when it’s called off, and leaves nothing behind', async () => {
  const key = await add(ann, LINK);
  net.silent.add(LINK);
  await ann.call(kept.keep, { key });
  await eventually(async () => (await ann.call(kept.get, { key })).work?.state === 'running');
  expect(await ann.call(kept.remove, { key })).toMatchObject({ state: 'none' });
  expect([await files(), await rows('SELECT * FROM kept'), await rows('SELECT * FROM film_jobs')]).toEqual([
    [],
    [],
    [],
  ]);
});

it('takes no more than there’s room for, also when two ask at once [Q-222]', async () => {
  SPACE.most = 45 * MB;
  const links = [1, 2, 3].map((n) => `https://films.example/${n}.mp4`);
  for (const [n, link] of links.entries()) net.zips.set(link, filmOf(20 * MB, 2 * n + 3));
  const keys = [];
  for (const link of links) keys.push(await add(boss, link));
  const answers = await Promise.all(keys.map((key) => boss.raw(kept.keep, { key })));
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 200, 409]);
  const no = answers.find(({ status }) => status === 409)?.body;
  expect(no).toMatchObject({
    error: { code: 'full', text: 'Sang’s storage is full. The admin can clear some space' },
  });
  // Nothing was cleared for the one that didn't fit.
  await eventually(async () => (await rows("SELECT id FROM kept WHERE state = 'ready'")).length === 2);
});

it('keeps no film over 20 GB, and leaves the last fifth to people the admin trusts', async () => {
  net.files.set('huge', 20e9 + 1);
  const huge = await add(ann, driveLink('huge'));
  expect(await ann.no(kept.keep, { key: huge })).toEqual({
    status: 400,
    text: 'The film is too big: Sang keeps films of 20 GB at most',
  });
  SPACE.most = 25 * MB;
  const key = await add(ann, LINK); // 17 MB, and four fifths are 20
  await keep(ann, key);
  net.zips.set(OTHER, filmOf(5 * MB, 9));
  const other = await add(ben, OTHER);
  expect((await ben.no(kept.keep, { key: other })).status).toBe(409);
  // Nothing was cleared for them.
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'ready' });
});

it('stops a film that turns out bigger than there’s room for', async () => {
  SPACE.most = 24 * MB;
  net.links.set('https://films.example/unsaid.mp4', 200); // it says 5 MB
  const key = await add(ann, 'https://films.example/unsaid.mp4');
  net.zips.set('https://films.example/unsaid.mp4', filmOf(30 * MB));
  await ann.call(kept.keep, { key });
  expect(await until(ann, key, 'failed')).toMatchObject({
    why: 'Sang’s storage is full. The admin can clear some space',
  });
  expect(await files()).toEqual([]);
});

it('keeps two at a time for one person, and says their place to the rest', async () => {
  const links = [1, 2, 3, 4].map((n) => `https://films.example/${n}.mp4`);
  const keys: string[] = [];
  for (const [n, link] of links.entries()) {
    net.zips.set(link, filmOf(9 * MB, 2 * n + 3));
    keys.push(await add(ann, link));
  }
  for (const link of links.slice(0, 2)) net.silent.add(link);
  for (const key of keys) await ann.call(kept.keep, { key });
  const works = async () => Promise.all(keys.map(async (key) => (await ann.call(kept.get, { key })).work));
  await eventually(async () => (await works()).filter((work) => work?.state === 'running').length === 2);
  expect((await works()).slice(2)).toMatchObject([
    { state: 'queued', place: 1 },
    { state: 'queued', place: 2 },
  ]);
  // A place is free, so the next one starts by itself.
  await ann.call(kept.remove, { key: keys[0] ?? '' });
  await until(ann, keys[2] ?? '', 'ready');
  await until(ann, keys[3] ?? '', 'ready');
});

it('stays a day, or a week for people the admin trusts, and trust counts at once [Q-177]', async () => {
  const key = await add(ann, LINK);
  const day = 24 * 3600_000;
  const { goesAt } = await keep(ann, key);
  expect(goesAt).toBeGreaterThan(Date.now() + day - 60_000);
  expect(goesAt).toBeLessThanOrEqual(Date.now() + day);
  const [person] = (await boss.call(admin.people, { q: 'ann' })).people;
  await boss.call(admin.changePerson, { id: String(person?.id), trusted: true });
  expect((await ann.call(kept.get, { key })).goesAt).toBe((goesAt ?? 0) + 6 * day);

  await env.DB.prepare('UPDATE kept SET since = since - ?1, used_at = used_at - ?1')
    .bind(8 * day)
    .run();
  await doChores(env, Date.UTC(2027, 0, 1, 5, 0));
  expect([await files(), await ann.call(kept.get, { key })]).toMatchObject([[], { state: 'none' }]);
});

it('says so when a film got lost on its way, and frees its place', async () => {
  const key = await add(ann, LINK);
  net.silent.add(LINK);
  await ann.call(kept.keep, { key });
  await eventually(async () => (await ann.call(kept.get, { key })).work?.state === 'running');
  const [job] = await rows<{ id: string }>('SELECT id FROM film_jobs');
  await env.DB.prepare("UPDATE film_jobs SET id = 'nobody-knows-me' WHERE id = ?").bind(job?.id).run();
  await doChores(env, Date.now() + 11 * 60_000);
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'failed', work: null });
});

it('keeps a film out of a zip, and then plays it without the zip [Q-266]', async () => {
  const [one, two] = [filmOf(9 * MB, 3), filmOf(9 * MB, 5)];
  const zip = 'https://files.example/show.zip';
  net.zips.set(
    zip,
    await zipOf([
      { name: 'One.mp4', bytes: one },
      { name: 'Two.mp4', bytes: two, squeezed: true },
    ]),
  );
  const { playlists: made } = await ann.call(library.add, { links: [zip] });
  const { videos } = await ann.call(library.videos, { in: made[0]?.id as 'mine' });
  const keys = videos.map(({ key }) => key);
  const versions: (string | null)[] = [];
  for (const key of keys) {
    versions.push((await ann.call(films.open, { key })).version);
    await keep(ann, key);
  }
  net.zips.delete(zip);
  for (const [i, bytes] of [one, two].entries()) {
    const open = await ann.call(films.open, { key: keys[i] ?? '' });
    expect(open.version).toBe(versions[i]);
    expect(await print((await get(open.url)).bytes)).toBe(await print(bytes));
  }
});

it('keeps all of a playlist with one ask, in order, as far as there’s room [Q-264]', async () => {
  const links = [1, 2, 3].map((n) => `https://films.example/episode-${n}.mp4`);
  for (const [n, link] of links.entries()) net.zips.set(link, filmOf(9 * MB, 2 * n + 3));
  const { id } = await ann.call(playlists.create, { name: 'Show' });
  const { videos } = await ann.call(library.add, { links: [...links, youTubeLink('trailer')], playlist: id });
  // Of which people the admin doesn't trust have four fifths. Each film is promised 16 at least.
  SPACE.most = 40 * MB;
  expect(await ben.no(kept.keepAll, { id })).toMatchObject({ status: 404 });
  const { why, ...first } = await ann.call(kept.keepAll, { id });
  expect(first).toEqual({ kept: 2, left: 2 });
  expect(why).toMatch(/storage is full/);
  const stateOf = async (i: number) => (await ann.call(kept.get, { key: videos[i]?.key ?? '' })).state;
  await eventually(async () => (await stateOf(0)) === 'ready' && (await stateOf(1)) === 'ready');
  expect(await stateOf(2)).toBe('none');

  // Asked again with more room, it goes on with those that aren't here, and says what can't be.
  SPACE.most = ALL;
  expect(await ann.call(kept.keepAll, { id })).toEqual({
    kept: 3,
    left: 1,
    why: 'YouTube doesn’t let its videos be saved',
  });
});

it('takes what someone took out of their history out of the database too, a day later', async () => {
  const key = await add(ann, LINK);
  await ann.call(films.progress, { key, at: 60, length: 600 });
  await ann.call(library.forgetPlayed, { keys: [key] });
  const night = Date.UTC(2027, 0, 1, 22, 3);
  const last = (hours: number) =>
    env.DB.prepare('UPDATE progress SET updated_at = ?')
      .bind(night - hours * 3600_000)
      .run();
  await last(20);
  await doChores(env, night);
  expect(await rows('SELECT forgotten FROM progress')).toHaveLength(1);
  await last(25);
  await doChores(env, night);
  expect(await rows('SELECT forgotten FROM progress')).toEqual([]);
});
