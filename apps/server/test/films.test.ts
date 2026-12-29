import { env } from 'cloudflare:workers';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerRoom } from '../src/rooms/asks.ts';
import { eventually, pathOf, reset, Visitor } from './helpers.ts';
import { driveId, driveLink, filmOf, folderLink, Internet, youTubeId, youTubeLink } from './internet.ts';

const { films, library, playlists } = routes;
let net: Internet;
let ann: Visitor;
beforeEach(async () => {
  net = new Internet();
  net.files.set('one', 5000);
  net.links.set('https://films.example/a.mp4', 200);
  ann = await new Visitor().signIn('ann');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});
const add = async (link: string, who = ann) => (await who.call(library.add, { links: [link] })).videos[0]?.key ?? '';
const history = async (who: Visitor, where: 'history' | 'going' = 'history') =>
  (await who.call(library.videos, { in: where })).videos;

describe('opening a film', () => {
  it('says all a player needs, without asking anyone', async () => {
    const [drive, tube, link] = [
      await add(driveLink('one')),
      await add(youTubeLink('song')),
      await add('https://films.example/a.mp4'),
    ];
    const before = net.asked.length;
    expect(await ann.call(films.open, { key: drive })).toMatchObject({
      key: drive,
      version: 'md5-one-5000',
      title: 'one',
      length: 60,
      kind: 'file',
      url: `https://www.googleapis.com/drive/v3/files/${driveId('one')}?alt=media&supportsAllDrives=true&key=a%20key`,
      expires: null,
      size: 5000,
      mime: 'video/mp4',
      ready: 'as-is',
      at: 0,
    });
    expect(await ann.call(films.open, { key: tube })).toMatchObject({ kind: 'youtube', youtube: youTubeId('song') });
    expect(await ann.call(films.open, { key: link })).toMatchObject({
      kind: 'file',
      url: 'https://films.example/a.mp4',
      size: 5_000_000,
      ready: 'as-is',
    });
    expect(net.asked.length).toBe(before);
    expect(await answerRoom(env, 'film.open', { key: drive, account: 'ann' })).toEqual({
      ok: true,
      key: drive,
      title: 'one',
      kind: 'film',
      version: 'md5-one-5000',
      length: 60,
      thumb: expect.stringContaining(driveId('one')),
    });
  });

  it('says which film a device has to look into first: an MKV, and not an MP4 [Q-488]', async () => {
    net.files.set('two mkv', 6000);
    for (const [name, ready] of [
      ['one', 'as-is'],
      ['two mkv', 'check'],
    ] as const)
      expect(await ann.call(films.open, { key: await add(driveLink(name)) })).toMatchObject({ ready });
  });

  it('asks the site when a player couldn’t, and says what’s wrong or what’s new [Q-191, Q-192, Q-194]', async () => {
    const key = await add(driveLink('one'));
    net.files.set('one', 7000);
    const { version } = await ann.call(films.open, { key });
    const again = await ann.call(films.open, { key, again: true });
    expect(again).toMatchObject({ version: 'md5-one-7000', size: 7000 });
    expect(await ann.no(films.address, { key, version })).toMatchObject({
      status: 404,
      text: expect.stringMatching(/changed/),
    });
    expect(await ann.call(films.address, { key, version: again.version })).toMatchObject({ expires: null });

    net.files.set('one', false);
    const failing = async () => (await ann.call(library.video, { key })).failing;
    expect((await ann.no(films.open, { key, again: true })).text).toMatch(/isn’t shared/);
    // Everyone in a room reports the same moment: it counts once.
    await ann.no(films.open, { key, again: true });
    expect(await failing()).toBe(false);
    await env.DB.prepare('UPDATE videos SET failed_at = 1').run();
    await ann.no(films.open, { key, again: true });
    expect(await failing()).toBe(true);
    net.files.set('one', 7000);
    await ann.call(films.open, { key, again: true });
    expect(await failing()).toBe(false);
  });

  it('goes to a TV through Sang when only Sang’s pages may ask for it, in parts, without signing in [Q-162, Q-329]', async () => {
    const key = await add(driveLink('one'));
    const { version, url: own } = await ann.call(films.open, { key });
    const { url } = await ann.call(films.address, { key, version, tv: true });
    expect([new URL(own).host, new URL(url).host]).toEqual(['www.googleapis.com', 'sang.test']);
    net.zips.set('one', filmOf(5000));
    const tv = (method: string, range?: string) =>
      new Visitor().fetch(method, pathOf(url), undefined, range ? { range } : {});

    const some = await tv('GET', 'bytes=100-199');
    expect([some.status, some.headers.get('content-range')]).toEqual([206, 'bytes 100-199/5000']);
    expect(some.headers.get('access-control-allow-origin')).toBe('*');
    expect((await some.arrayBuffer()).byteLength).toBe(100);
    const head = await tv('HEAD');
    expect([head.status, head.headers.get('content-length')]).toEqual([200, '5000']);
    expect((await tv('POST')).status).toBe(404);
    net.zips.delete('one');
    net.files.set('one', false);
    expect((await tv('GET')).status).toBe(404);
  });

  it('has the name someone gave it for them alone, and says what it’s called for everybody else', async () => {
    const link = 'https://films.example/a.mp4';
    const key = await add(link);
    const { title } = await ann.call(films.open, { key });
    await ann.call(library.change, { key, title: 'Our holiday' });
    const ben = await new Visitor().signIn('ben');
    await add(link, ben);
    expect(await ann.call(films.open, { key })).toMatchObject({ who: 'ann', title: 'Our holiday', called: title });
    expect(await ben.call(films.open, { key })).toMatchObject({ who: 'ben', title, called: title });
  });

  it('gives a TV the link of a film anyone may ask for [Q-330]', async () => {
    const link = 'https://films.example/a.mp4';
    const key = await add(link);
    const { version } = await ann.call(films.open, { key });
    expect(await ann.call(films.address, { key, version, tv: true })).toEqual({ url: link, expires: null });
  });

  it('counts against a link only when it’s the link: not a busy site, and for all who have it [Q-191, Q-193]', async () => {
    const link = 'https://films.example/a.mp4';
    const key = await add(link);
    const ben = await new Visitor().signIn('ben');
    await add(link, ben);
    const failing = async (who: Visitor) => (await who.call(library.video, { key })).failing;
    const twice = async () => {
      for (let i = 0; i < 2; i++) {
        await ben.raw(films.open, { key, again: true });
        await env.DB.prepare('UPDATE videos SET failed_at = 1').run();
      }
    };
    net.links.set(link, 429);
    await twice();
    expect([await failing(ann), await failing(ben)]).toEqual([false, false]);
    net.links.set(link, 410);
    await twice();
    expect([await failing(ann), await failing(ben)]).toEqual([true, true]);
  });

  it('puts what someone plays in their Library, once, unless they have it in something they follow [Q-205, Q-213, Q-532]', async () => {
    const key = await add(driveLink('one'));
    await ann.call(library.change, { key, visibility: 'public' });
    const ben = await new Visitor().signIn('ben');
    await ben.call(films.open, { key });
    expect((await new Visitor().raw(films.open, { key })).status).toBe(401);
    const mine = async () =>
      (await ben.call(library.videos, { in: 'mine' })).videos.map((v) => [v.title, v.visibility]);
    expect(await eventually(async () => ((await mine()).length ? await mine() : null))).toEqual([['one', 'private']]);
    net.folders.set('show', ['a']);
    const list = (await ben.call(library.add, { links: [folderLink('show')] })).playlists[0]?.id ?? '';
    const inside = (await ben.call(library.videos, { in: list as 'mine' })).videos[0]?.key ?? '';
    await ben.call(films.open, { key: inside });
    await scheduler.wait(50);
    expect(await mine()).toHaveLength(1);
  });
});

describe('where someone is', () => {
  it('is kept, newest last, and shows to them only, in the history and what they were in the middle of [Q-158, Q-252, Q-413, Q-414, Q-415]', async () => {
    const [one, song] = [await add(driveLink('one')), await add(youTubeLink('song'))];
    const now = Date.now();
    await ann.call(films.progress, { key: one, at: 20.7, length: 60.2, when: now - 5000 });
    await ann.call(films.progress, { key: song, at: 5, when: now - 1000 });
    expect((await history(ann)).map((v) => [v.key, v.at, v.length])).toEqual([
      [song, 5, null],
      [one, 20, 60],
    ]);
    // One that was kept while offline comes late, and one from a clock that runs ahead counts as now.
    await ann.call(films.progress, { key: one, at: 3, when: now - 60_000 });
    expect((await ann.call(films.open, { key: one })).at).toBe(20);
    await ann.call(films.progress, { key: one, at: 55, when: now + 9e9 });
    expect((await history(ann))[0]).toMatchObject({ key: one, at: 55, watched: true });
    expect((await history(ann))[0]?.when).toBeLessThanOrEqual(Date.now());
    expect((await history(ann, 'going')).map((v) => v.key)).toEqual([song]);
    for (const role of ['user', 'admin'] as const) {
      const other = await new Visitor().signIn(`${role}-ben`, role);
      expect([await history(other), await history(other, 'going')]).toEqual([[], []]);
    }
    expect((await ann.call(films.open, { key: one })).at).toBe(0);
    await ann.call(library.forgetPlayed, { keys: [one] });
    expect((await history(ann)).map((v) => v.key)).toEqual([song]);
    expect((await ann.call(library.videos, { in: 'mine' })).videos).toHaveLength(2);
  });

  it('is each person’s own, and goes when they take the video out of their Library [Q-214, Q-252]', async () => {
    const key = await add(driveLink('one'));
    const ben = await new Visitor().signIn('ben');
    await add(driveLink('one'), ben);
    await ben.call(playlists.create, { name: 'Night', keys: [key] });
    await ann.call(films.progress, { key, at: 20, length: 60 });
    expect(await history(ben)).toEqual([]);
    await ben.call(films.progress, { key, at: 40, length: 60 });
    await ann.call(library.remove, { keys: [key] });
    expect([await history(ann, 'going'), (await ann.call(library.videos, { in: 'mine' })).videos]).toEqual([[], []]);
    expect(await history(ben, 'going')).toMatchObject([{ key, at: 40 }]);
    expect((await ben.call(playlists.list, {})).playlists).toMatchObject([{ name: 'Night', videos: 1 }]);
  });

  it('can be marked by hand, and taking the mark off keeps their place', async () => {
    const [one, song] = [await add(driveLink('one')), await add(youTubeLink('song'))];
    await ann.call(films.progress, { key: one, at: 20, length: 60 });
    await ann.call(library.watched, { keys: [one, song], watched: true });
    const state = async () =>
      (await ann.call(library.videos, { in: 'mine', sort: 'az' })).videos.map((v) => [v.watched, v.at]);
    expect(await state()).toEqual([
      [true, 20],
      [true, 0],
    ]);
    // A mark alone was never watched here, so it isn't history.
    expect(await history(ann)).toHaveLength(1);
    await ann.call(library.watched, { keys: [one, song], watched: false });
    expect(await state()).toEqual([
      [false, 20],
      [false, 0],
    ]);
  });

  it('comes from the room for everyone in it, also for a film that was never theirs [Q-211]', async () => {
    const key = await add(driveLink('one'));
    const ben = await new Visitor().signIn('ben');
    await answerRoom(env, 'progress.save', { accounts: ['ann', 'ben', 'nobody'], key, at: 30, length: 60 });
    expect((await history(ann))[0]).toMatchObject({ at: 30, closed: false });
    expect(await history(ben)).toMatchObject([{ title: 'one', at: 30, closed: true, thumb: null }]);
    expect(await history(ben, 'going')).toEqual([]);
  });

  it('stays out of the history once taken off, also while a room plays on, until they open it again [Q-114] [Q-366]', async () => {
    const key = await add(driveLink('one'));
    const room = () => answerRoom(env, 'progress.save', { accounts: ['ann'], key, at: 30, length: 60 });
    await room();
    await ann.call(library.forgetPlayed, { keys: [key] });
    await room();
    expect(await history(ann)).toEqual([]);
    expect(await history(ann, 'going')).toEqual([]);
    expect((await ann.call(films.open, { key })).at).toBe(0);
    await room();
    expect(await history(ann)).toMatchObject([{ key, at: 30 }]);
  });

  it('isn’t kept for a film they can’t see', async () => {
    const key = await add(driveLink('one'));
    const ben = await new Visitor().signIn('ben');
    await ben.call(films.progress, { key, at: 5 });
    await ben.call(library.watched, { keys: [key], watched: true });
    expect(await history(ben)).toEqual([]);
    const { n } = (await env.DB.prepare('SELECT count(*) AS n FROM progress').first<{ n: number }>()) ?? { n: -1 };
    expect(n).toBe(0);
  });
});

it('a film that’s next in a room is open to whoever is in it, there and while they are', async () => {
  net.links.set('https://films.example/one.mp4', 200);
  const key = await add('https://films.example/one.mp4');
  const other = await add(driveLink('two'));
  const room = await ann.room('Film night');
  const ben = await new Visitor().signIn('ben');
  const seats = [await ann.enter(room.id), await ben.enter(room.id)] as const;
  await seats[0].wait('welcome');
  await seats[1].wait('welcome');
  const cards = async () =>
    (await ben.call(films.cards, { keys: `${other},${key},nothing`, room: room.id })).videos.map((v) => v.title);
  expect(await cards()).toEqual([]);
  expect((await ben.raw(films.open, { key, room: room.id })).status).toBe(404);
  seats[0].say({ t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key, title: 'one' } } });
  await eventually(async () => (await cards()).length === 1);
  expect(await cards()).toEqual(['one']);
  expect(await ben.call(films.open, { key, room: room.id })).toMatchObject({ title: 'one', kind: 'file' });
  expect((await ben.raw(films.open, { key })).status).toBe(404);
});

it('a list that’s getting old is asked for again in the background, by one of its visitors', async () => {
  net.folders.set('show', ['a']);
  const id = (await ann.call(library.add, { links: [folderLink('show')] })).playlists[0]?.id ?? '';
  net.folders.set('show', ['a', 'b']);
  const seen = async () => (await ann.call(library.videos, { in: id as 'mine' })).videos.length;
  expect(await seen()).toBe(1);
  await env.DB.prepare('UPDATE sources SET checked_at = 1').run();
  const before = net.asked.length;
  await Promise.all([seen(), seen(), seen()]);
  await eventually(async () => (await seen()) === 2);
  expect(net.asked.length - before).toBe(2); // the folder and its files, once
  expect((await ann.call(playlists.get, { id })).videos).toBe(2);
});
