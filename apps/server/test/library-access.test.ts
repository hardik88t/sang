import { env } from 'cloudflare:workers';
import { type Route, routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerRoom } from '../src/rooms/asks.ts';
import { eventually, reset, Visitor } from './helpers.ts';
import { driveLink, folderLink, Internet } from './internet.ts';

const { films, library, playlists, rooms } = routes;
type Level = 'public' | 'unlisted' | 'private';
let net: Internet;
let ann: Visitor;
/** ben opened Ann's links while they worked, cat never did, and dan is the admin. */
let people: Record<'owner' | 'opened' | 'stranger' | 'admin', Visitor>;
beforeEach(async () => {
  net = new Internet();
  for (const name of ['one', 'two']) net.files.set(name, 5000);
  net.folders.set('show', ['a', 'b']);
  ann = await new Visitor().signIn('ann');
  people = {
    owner: ann,
    opened: await new Visitor().signIn('ben'),
    stranger: await new Visitor().signIn('cat'),
    admin: await new Visitor().signIn('dan', 'admin'),
  };
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const status = async <R extends Route>(who: Visitor, route: R, input: Parameters<Visitor['raw']>[1]) =>
  (await who.raw(route, input as never)).status;
const addOne = async (name = 'one') => (await ann.call(library.add, { links: [driveLink(name)] })).videos[0]?.key ?? '';
const SEES = {
  public: { owner: true, opened: true, stranger: true, admin: true },
  unlisted: { owner: true, opened: true, stranger: false, admin: false },
  private: { owner: true, opened: false, stranger: false, admin: false },
};
const LEVELS = ['public', 'unlisted', 'private'] as const;
type Person = keyof typeof SEES.public;
const each = (level: Level) => Object.entries(SEES[level]) as [Person, boolean][];

async function follow(level: Level) {
  const got = await ann.call(library.add, { links: [folderLink('show')], visibility: 'unlisted' });
  const id = got.playlists[0]?.id ?? '';
  const share = (await ann.call(playlists.get, { id })).share ?? '';
  await people.opened.call(library.open, { share });
  await ann.call(playlists.change, { id, visibility: level });
  const key = (await ann.call(library.videos, { in: id as 'mine' })).videos[0]?.key ?? '';
  return { id, key, share };
}
async function own(level: Level) {
  const key = await addOne();
  const { id, share } = await ann.call(playlists.create, { name: 'Own', visibility: 'unlisted', keys: [key] });
  await people.opened.call(library.open, { share: share ?? '' });
  await ann.call(playlists.change, { id, visibility: level });
  return { id, key, share: share ?? '' };
}

describe.each([
  ['a playlist of her own', own],
  ['a playlist that follows a folder', follow],
])('%s', (_, make) => {
  it.each(LEVELS)(
    'that’s %s is open to whoever may see it, and to nobody else in any way [Q-243, Q-245, Q-250]',
    async (level) => {
      const { id, key } = await make(level);
      for (const [who, sees] of each(level)) {
        const person = people[who];
        const name = `${who}, ${level}`;
        const ok = sees ? 200 : 404;
        expect(await status(person, playlists.get, { id }), name).toBe(ok);
        expect(await status(person, library.videos, { in: id }), name).toBe(ok);
        expect(await status(person, library.video, { key }), name).toBe(ok);
        expect(await status(person, films.address, { key, version: '1' }), name).toBe(404);
        expect(await status(person, films.open, { key }), name).toBe(ok);
        const { playlists: listed } = await person.call(playlists.list, {});
        expect(
          listed.some((p) => p.id === id),
          name,
        ).toBe(sees);
        expect(
          (await person.call(library.videos, { in: 'all' })).videos.some((v) => v.key === key),
          name,
        ).toBe(sees);
        const asked = await answerRoom(env, 'film.open', { key, account: person.name });
        expect(asked.ok, name).toBe(sees);
      }
    },
  );

  it.each(LEVELS)('that’s %s is changed by her, and by the admin when they see it [Q-241]', async (level) => {
    const { id, key } = await make(level);
    for (const [who, sees] of each(level)) {
      if (who === 'owner') continue;
      const name = `${who}, ${level}`;
      const manages = who === 'admin' && sees;
      const [refused, only] = sees ? [manages ? 200 : 403, 403] : [404, 404];
      expect(await status(people[who], playlists.change, { id, name: 'Other' }), name).toBe(refused);
      expect(await status(people[who], playlists.change, { id, visibility: 'public' }), name).toBe(only);
      expect(await status(people[who], playlists.newLink, { id }), name).toBe(only);
      const hidden = await status(people[who], playlists.hide, { id, keys: [key], hidden: true });
      expect(hidden, name).toBe(manages ? 204 : refused);
      if (!manages) expect(await status(people[who], playlists.remove, { id }), name).toBe(refused);
    }
    expect((await ann.call(playlists.get, { id })).visibility).toBe(level);
    if (level === 'public') expect(await status(people.admin, playlists.remove, { id })).toBe(204);
  });

  it('leaves out what’s hidden, for all but those who manage it [Q-245]', async () => {
    const { id, key } = await make('public');
    await ann.call(playlists.hide, { id, keys: [key], hidden: true });
    const seen = async (who: Visitor) =>
      (await who.call(library.videos, { in: id as 'mine' })).videos.filter((v) => v.key === key).map((v) => v.hidden);
    expect([await seen(ann), await seen(people.admin), await seen(people.stranger)]).toEqual([[true], [true], []]);
    expect(await status(people.stranger, films.open, { key })).toBe(404);
    await ann.call(playlists.hide, { id, keys: [key], hidden: false });
    expect(await seen(people.stranger)).toEqual([false]);
  });
});

describe('a video by itself', () => {
  it.each(LEVELS)('that’s %s is open to whoever may see it', async (level) => {
    const key = await addOne();
    const { share } = await ann.call(library.change, { key, visibility: 'unlisted' });
    expect(await people.opened.call(library.open, { share: share ?? '' })).toEqual({
      kind: 'video',
      id: key,
      name: 'one',
    });
    await ann.call(library.change, { key, visibility: level });
    for (const [who, sees] of each(level)) {
      const person = people[who];
      const name = `${who}, ${level}`;
      expect(await status(person, library.video, { key }), name).toBe(sees ? 200 : 404);
      expect(await status(person, films.open, { key }), name).toBe(sees ? 200 : 404);
      if (who === 'owner') continue;
      // Opening it put it in their Library too, which is why this comes from a page that never played it.
      const { videos } = await person.call(library.videos, { in: 'shared' });
      expect(
        videos.map((v) => [v.key, v.by]),
        name,
      ).toEqual(sees ? [[key, 'ann']] : []);
      await env.DB.prepare('DELETE FROM items WHERE owner_id <> (SELECT id FROM users WHERE username = ?)')
        .bind('ann')
        .run();
      expect(await status(person, library.change, { key, visibility: 'public' }), name).toBe(sees ? 403 : 404);
      expect(await status(person, library.newLink, { key }), name).toBe(403);
      if (who !== 'admin') expect(await status(person, library.remove, { keys: [key], by: 'ann' }), name).toBe(403);
    }
    const { removed } = await people.admin.call(library.remove, { keys: [key], by: 'ann' });
    expect(removed).toBe(level === 'public' ? 1 : 0);
  });

  it('follows the playlist it’s in: its own level and link stop counting [Q-248, Q-258]', async () => {
    const key = await addOne();
    const { share } = await ann.call(library.change, { key, visibility: 'unlisted' });
    await people.opened.call(library.open, { share: share ?? '' });
    const { id } = await ann.call(playlists.create, { name: 'Private', keys: [key] });
    expect(await status(people.opened, library.video, { key })).toBe(404);
    expect(await status(people.opened, library.open, { share: share ?? '' })).toBe(404);
    expect(await ann.no(library.change, { key, visibility: 'public' })).toMatchObject({
      status: 400,
      text: 'It’s in a playlist, so whoever sees the playlist sees it. Change the playlist instead',
    });
    await ann.call(playlists.takeOut, { id, keys: [key] });
    expect(await status(people.opened, library.video, { key })).toBe(404);
  });

  it.each(['stranger', 'admin'] as const)(
    'can’t be had by the %s naming it: not in a playlist, nor with one, nor under a name [Q-203, Q-216, Q-249]',
    async (who) => {
      const key = await addOne();
      const theirs = await ann.call(playlists.create, { name: 'Own', keys: [key] });
      const me = people[who];
      expect(await status(me, library.change, { key, title: 'Mine now' })).toBe(404);
      const { id } = await me.call(playlists.create, { name: 'Taken', keys: [key] });
      expect(await me.call(playlists.get, { id })).toMatchObject({ videos: 0 });
      expect(await status(me, playlists.put, { id, keys: [key] })).toBe(404);
      expect(await status(me, playlists.put, { id, playlist: theirs.id })).toBe(404);
      expect(await status(me, films.open, { key })).toBe(404);
    },
  );
});

it('a hidden video isn’t given away by the playlists it’s hidden in', async () => {
  // Cat has the video herself, and sees Ann's playlist, where it's hidden.
  const key = await addOne();
  const cat = people.stranger;
  await cat.call(library.add, { links: [driveLink('one')] });
  const { id } = await ann.call(playlists.create, { name: 'Own', visibility: 'public', keys: [key] });
  const seen = async (who: Visitor) => ({
    has: (await who.call(playlists.list, { with: key })).playlists.find((p) => p.id === id)?.has,
    on: (await who.call(library.video, { key })).playlists.length,
  });
  expect(await seen(cat)).toEqual({ has: 1, on: 1 });
  await ann.call(playlists.hide, { id, keys: [key], hidden: true });
  expect(await seen(cat)).toEqual({ has: 0, on: 0 });
  expect(await seen(ann)).toEqual({ has: 1, on: 1 });
});

describe('links', () => {
  it('stop working when there’s a new one, but whoever came by the old one stays', async () => {
    const { id, share } = await own('unlisted');
    const { share: fresh } = await ann.call(playlists.newLink, { id });
    const cat = people.stranger;
    expect(await cat.no(library.open, { share })).toMatchObject({
      status: 404,
      text: expect.stringMatching(/^That link/),
    });
    expect(await status(people.opened, playlists.get, { id })).toBe(200);
    expect(await cat.call(library.open, { share: fresh })).toMatchObject({ kind: 'playlist', id });
    await cat.call(library.forget, { kind: 'playlist', id });
    expect(await status(cat, playlists.get, { id })).toBe(404);
  });
});

describe('a playlist in a room', () => {
  it('is open to whoever has been let in, for as long as they are [Q-242, Q-246]', async () => {
    const { id, key } = await own('private');
    const cat = people.stranger;
    const room = await ann.room('Film night', { playlists: [id] });
    expect(await status(cat, films.open, { key })).toBe(404);
    const seat = await cat.enter(room.id);
    await seat.wait('welcome');
    await eventually(async () => (await status(cat, films.open, { key })) === 200);
    expect((await cat.call(playlists.list, { room: room.id })).playlists.map((p) => p.id)).toEqual([id]);
    // It's shown in the room only, not on their own pages.
    expect((await cat.call(playlists.list, {})).playlists).toEqual([]);
    await env.DB.prepare('DELETE FROM items WHERE owner_id <> (SELECT id FROM users WHERE username = ?)')
      .bind('ann')
      .run();
    await ann.call(rooms.block, { id: room.id, name: 'cat' });
    expect(await status(cat, films.open, { key })).toBe(404);
    await ann.call(rooms.unblock, { id: room.id, name: 'cat' });
    expect(await status(cat, films.open, { key })).toBe(404);
  });

  it.each(['stranger', 'admin'] as const)('gives the %s no more than the room does', async (who) => {
    const me = people[who];
    const keys = [await addOne('one'), await addOne('two')] as const;
    const { id } = await ann.call(playlists.create, { name: 'Own', visibility: 'unlisted', keys: [...keys] });
    await ann.call(playlists.hide, { id, keys: [keys[1]], hidden: true });
    const room = await ann.room('Film night', { playlists: [id] });
    const seat = await me.enter(room.id);
    await seat.wait('welcome');
    await eventually(async () => (await status(me, playlists.get, { id })) === 200);
    // Its link would let them keep it after the room lets go of it.
    expect(await me.call(playlists.get, { id })).toMatchObject({ role: 'guest', share: null, hidden: 0, videos: 1 });
    expect((await me.call(library.videos, { in: id as 'mine' })).videos.map((v) => v.key)).toEqual([keys[0]]);
    expect(await status(me, playlists.change, { id, name: 'Mine now' })).toBe(403);
    expect(await status(me, playlists.remove, { id })).toBe(403);
    expect(await status(me, films.open, { key: keys[1] })).toBe(404);
  });

  it('that isn’t the room owner’s counts only while they may open it themselves', async () => {
    const { id } = await own('unlisted');
    const { opened: ben, stranger: cat } = people;
    const room = await ben.room('Ben’s', { playlists: [id] });
    const seat = await cat.enter(room.id);
    await seat.wait('welcome');
    await eventually(async () => (await status(cat, playlists.get, { id })) === 200);
    await ann.call(playlists.change, { id, visibility: 'private' });
    expect(await status(cat, playlists.get, { id })).toBe(404);
    expect((await cat.call(playlists.list, { room: room.id })).playlists).toEqual([]);
  });
});

it('a film from a zip stays with whoever has the zip [Q-164, Q-263]', async () => {
  // Ann follows a zip; cat saves one of its films to a playlist while it's public.
  const { id, key } = await follow('public');
  await env.DB.prepare("UPDATE videos SET kind = 'zip', ref = 'a-zip/' || id WHERE id = ?").bind(key).run();
  const cat = people.stranger;
  await cat.call(playlists.create, { name: 'Saved', visibility: 'public', keys: [key] });
  expect(await status(cat, library.video, { key })).toBe(200);
  await ann.call(playlists.change, { id, visibility: 'private' });
  expect(await status(cat, library.video, { key })).toBe(404);
  expect(await status(people.admin, library.video, { key })).toBe(404);
  expect(await status(ann, library.video, { key })).toBe(200);
});
