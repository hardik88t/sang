import { env } from 'cloudflare:workers';
import { routes, type Visibility } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventually, reset, type Visitor } from '../helpers.ts';
import { driveLink } from '../internet.ts';
import { type Four, four, ownPlaylist, status } from './four.ts';

const { films, library, playlists, rooms } = routes;
let ann: Visitor;
let people: Four['people'];
beforeEach(async () => {
  ({ ann, people } = await four());
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});
const own = (level: Visibility) => ownPlaylist(people, level);
const addOne = async (name: string) => (await ann.call(library.add, { links: [driveLink(name)] })).videos[0]?.key ?? '';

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

  it('goes with the private room it’s in, for whoever is added and as long as they are [Q-242]', async () => {
    const { id, key } = await own('private');
    const cat = people.stranger;
    const room = await ann.room('Just us', { visibility: 'private', playlists: [id] });
    expect(await status(cat, playlists.list, { room: room.id })).toBe(404);
    await ann.call(rooms.addPerson, { id: room.id, name: 'cat' });
    expect((await cat.call(playlists.list, { room: room.id })).playlists.map((p) => p.id)).toEqual([id]);
    expect((await cat.call(playlists.list, {})).playlists).toEqual([]);
    expect(await status(cat, library.video, { key })).toBe(200);
    await ann.call(rooms.removePerson, { id: room.id, name: 'cat' });
    expect(await status(cat, library.video, { key })).toBe(404);
    await ann.call(rooms.addPerson, { id: room.id, name: 'cat' });
    await ann.call(rooms.remove, { id: room.id });
    expect(await status(cat, library.video, { key })).toBe(404);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM room_members').first('n')).toBe(0);
  });

  it('isn’t one until its owner chooses some: everyone sees their own there [Q-246]', async () => {
    await own('private');
    const cat = people.stranger;
    const { id } = await cat.call(playlists.create, { name: 'Cat’s' });
    const room = await ann.room('Plain', { visibility: 'public' });
    const seen = async () => (await cat.call(playlists.list, { room: room.id })).playlists.map((p) => p.id);
    expect(await seen()).toEqual([id]);
    await ann.call(rooms.change, { id: room.id, playlists: [id] });
    expect(await seen()).toEqual([]);
  });

  it('is looked at again by whoever is in there, when it changes or goes [Q-247]', async () => {
    const { id } = await own('unlisted');
    const { opened: ben, stranger: cat, admin: dan } = people;
    const room = await ann.room('Busy', { playlists: [id] });
    const hears = async (who: Visitor) => {
      const { webSocket } = await who.fetch('GET', '/ws/me', undefined, { upgrade: 'websocket' });
      let heard = 0;
      webSocket?.addEventListener('message', ({ data }) => {
        if (JSON.parse(String(data)).t === 'library.changed') heard++;
      });
      webSocket?.accept();
      return async (what: string) => {
        await eventually(() => heard > 0, `${who.name} to hear that ${what}`);
        heard = 0;
      };
    };
    let outside = 0;
    const { webSocket } = await dan.fetch('GET', '/ws/me', undefined, { upgrade: 'websocket' });
    webSocket?.addEventListener('message', () => outside++);
    webSocket?.accept();
    const [bens, cats] = [await hears(ben), await hears(cat)];
    // The room writes this down itself, but no more than once in five seconds.
    const now = JSON.stringify({ people: ['ben', 'cat'], film: null });
    await env.DB.prepare('UPDATE rooms SET now = ? WHERE link = ?').bind(now, room.id).run();

    const both = async (what: string) => Promise.all([bens(what), cats(what)]);
    await ann.call(playlists.change, { id, visibility: 'private' });
    await both('it is private');
    await ann.call(playlists.remove, { id });
    await both('it is gone');
    await ann.call(rooms.change, { id: room.id, playlists: null });
    await both('the room shows others');
    expect(outside).toBe(0);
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
