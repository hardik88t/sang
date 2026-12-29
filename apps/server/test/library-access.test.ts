import { env } from 'cloudflare:workers';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerRoom } from '../src/rooms/asks.ts';
import { type Four, four, ownPlaylist, status } from './access/four.ts';
import { reset, type Visitor } from './helpers.ts';
import { driveLink, folderLink, type Internet } from './internet.ts';

const { films, library, playlists } = routes;
type Level = 'public' | 'unlisted' | 'private';
let net: Internet;
let ann: Visitor;
let people: Four['people'];
beforeEach(async () => {
  ({ net, ann, people } = await four());
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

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
const own = (level: Level) => ownPlaylist(people, level);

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

it.each([
  [
    'a playlist of her own',
    async () => (await ann.call(playlists.create, { name: 'Family', keys: [await addOne()] })).id,
  ],
  ['a folder she follows', async () => (await ann.call(library.add, { links: [folderLink('show')] })).playlists[0]?.id],
])('%s is private until she says otherwise, for the admin as for anyone [Q-243]', async (_, make) => {
  const id = (await make()) ?? '';
  const { visibility, share } = await ann.call(playlists.get, { id });
  expect(visibility).toBe('private');
  for (const who of [people.stranger, people.admin]) {
    expect((await who.call(playlists.list, {})).playlists).toEqual([]);
    expect((await who.call(library.videos, { in: 'all' })).videos).toEqual([]);
    expect(await status(who, library.videos, { in: id as 'mine' })).toBe(404);
    expect(await status(who, playlists.refresh, { id })).toBe(404);
    expect(await status(who, library.open, { share: share ?? '' })).toBe(404);
  }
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

  it('is as open as the most open of her playlists it’s in [Q-429]', async () => {
    const key = await addOne();
    const level = async () => (await ann.call(library.videos, { in: 'mine' })).videos[0]?.visibility;
    await ann.call(library.change, { key, visibility: 'public' });
    expect(await level()).toBe('public');
    await ann.call(playlists.create, { name: 'Private', keys: [key] });
    expect([await level(), await status(people.stranger, library.video, { key })]).toEqual(['private', 404]);
    const { id } = await ann.call(playlists.create, { name: 'Unlisted', visibility: 'unlisted', keys: [key] });
    expect(await level()).toBe('unlisted');
    await ann.call(playlists.change, { id, visibility: 'public' });
    expect([await level(), await status(people.stranger, library.video, { key })]).toEqual(['public', 200]);
    // Someone else's playlist has no say in it.
    const cat = people.stranger;
    await cat.call(playlists.create, { name: 'Cat’s', visibility: 'public', keys: [key] });
    await ann.call(playlists.change, { id, visibility: 'private' });
    expect(await level()).toBe('private');
  });

  it('is asked about at its site only for someone who may see it [Q-250]', async () => {
    const key = await addOne();
    const before = net.asked.length;
    for (const who of [people.stranger, people.admin])
      for (const again of [true, false]) expect(await status(who, films.open, { key, again })).toBe(404);
    expect(net.asked.length).toBe(before);
    await ann.call(films.open, { key, again: true });
    expect(net.asked.length).toBe(before + 1);
  });

  it('follows the playlist it’s in: its own level and link stop counting [Q-248]', async () => {
    const key = await addOne();
    expect((await ann.call(library.video, { key })).visibility).toBe('private');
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
    'can’t be had by the %s who names it: not in a playlist, nor with one, nor under a name [Q-203, Q-216, Q-249]',
    async (who) => {
      const key = await addOne();
      const theirs = await ann.call(playlists.create, { name: 'Own', keys: [key] });
      const other = people[who];
      expect(await status(other, library.change, { key, title: 'Mine now' })).toBe(404);
      const { id } = await other.call(playlists.create, { name: 'Taken', keys: [key] });
      expect(await other.call(playlists.get, { id })).toMatchObject({ videos: 0 });
      expect(await status(other, playlists.put, { id, keys: [key] })).toBe(404);
      expect(await status(other, playlists.put, { id, playlist: theirs.id })).toBe(404);
      expect(await status(other, films.open, { key })).toBe(404);
      // One she shares can be saved. That's their own entry for the same film, and hers stays as it is.
      await ann.call(library.change, { key, title: 'Ann’s name' });
      await ann.call(playlists.change, { id: theirs.id, visibility: 'public' });
      expect(await other.call(playlists.put, { id, keys: [key] })).toMatchObject({ added: 1 });
      await other.call(library.change, { key, title: 'Mine now' });
      expect(await ann.call(library.video, { key })).toMatchObject({ title: 'Ann’s name', visibility: 'public' });
    },
  );

  it('in a folder that is no longer shared isn’t given to someone new from what Sang knows [Q-251]', async () => {
    const { id } = await follow('private');
    net.folders.set('show', false);
    const { playlists: got, problems } = await people.stranger.call(library.add, { links: [folderLink('show')] });
    expect([got, problems]).toEqual([[], [expect.objectContaining({ text: expect.stringMatching(/shared/) })]]);
    // Whoever had it keeps the list, also when it's asked for again.
    await ann.raw(playlists.refresh, { id });
    expect((await ann.call(library.videos, { in: id as 'mine' })).videos).toHaveLength(2);
  });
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
