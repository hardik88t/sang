import { env } from 'cloudflare:workers';
import { CLOSE, type Route, type RouteInput, routes, type Visibility } from '@sang/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../../src/core/db.ts';
import { playlistOpeners, playlists, rooms, users } from '../../src/db/schema/index.ts';
import { chosenPlaylists } from '../../src/rooms/repo.ts';
import { eventually, reset, Visitor } from '../helpers.ts';

afterEach(() => reset());

const r = routes.rooms;
const db = database(env);
const LEVELS = ['public', 'unlisted', 'private'] as const;

// Everybody who can stand before a room, and what the owner did about them.
const PEOPLE = ['owner', 'added', 'visitor', 'stranger', 'blocked'] as const;
type Person = (typeof PEOPLE)[number];

async function roomWith(person: Person, level: Visibility, admin: boolean) {
  const owner = await new Visitor().signIn();
  const who = person === 'owner' ? owner : await new Visitor().signIn(undefined, admin ? 'admin' : 'user');
  const { id } = await owner.room('Film night', { visibility: 'unlisted' });
  if (person === 'visitor') {
    await (await who.enter(id)).wait('welcome');
    await eventually(async () => (await who.call(r.list, {})).rooms.length === 1);
  }
  if (person === 'added') await owner.call(r.addPerson, { id, name: who.name });
  if (person === 'blocked') await owner.call(r.block, { id, name: who.name });
  if (level !== 'unlisted') await owner.call(r.change, { id, visibility: level });
  return { id, who, owner };
}
const status = async <R extends Route>(who: Visitor, route: R, input: RouteInput<R>) =>
  (await who.raw(route, input)).status;

describe('every route of a room', () => {
  const cases = LEVELS.flatMap((level) =>
    PEOPLE.flatMap((person) => [
      [level, person, false] as const,
      ...(person === 'owner' ? [] : [[level, person, true] as const]),
    ]),
  );
  it.each(cases)('%s, asked by the %s (admin: %s) [Q-233, Q-241]', async (level, person, admin) => {
    const { id, who } = await roomWith(person, level, admin);
    const other = await new Visitor().signIn();
    const opens = person !== 'blocked' && (level !== 'private' || person === 'owner' || person === 'added');
    const answer = (allowed: boolean, ok: number) => (!opens ? 404 : allowed ? ok : 403);
    const keeper = person === 'owner' || admin;
    const owner = person === 'owner';

    expect({
      get: await status(who, r.get, { id }),
      rename: await status(who, r.change, { id, name: 'Later' }),
      kick: await status(who, r.kick, { id, name: other.name }),
      block: await status(who, r.block, { id, name: other.name }),
      unblock: await status(who, r.unblock, { id, name: other.name }),
      level: await status(who, r.change, { id, name: 'Later', visibility: level }),
      playlists: await status(who, r.change, { id, playlists: [] }),
      add: await status(who, r.addPerson, { id, name: other.name }),
      takeAway: await status(who, r.removePerson, { id, name: other.name }),
    }).toEqual({
      get: answer(true, 200),
      rename: answer(keeper, 200),
      kick: answer(keeper, 204),
      block: answer(keeper, 200),
      unblock: answer(keeper, 200),
      level: answer(owner, 200),
      playlists: answer(owner, 200),
      add: answer(owner, 200),
      takeAway: answer(owner, 200),
    });
    const listed = (await who.call(r.list, {})).rooms.length === 1;
    // The list leaves out what one has to have the link for.
    expect(listed).toBe(opens && !(level === 'unlisted' && person === 'stranger'));
    const seat = await who.enter(id);
    await eventually(() => seat.closed !== null || seat.heard.length > 0, 'an answer at the door');
    expect({ closed: seat.closed, heardNothing: seat.heard.length === 0 }).toEqual(
      opens ? { closed: null, heardNothing: false } : { closed: CLOSE.gone, heardNothing: true },
    );

    const newLink = await status(who, r.newLink, { id });
    expect(newLink).toBe(answer(owner, 200));
    const [room] = await db.select({ link: rooms.link }).from(rooms);
    expect(await status(who, r.remove, { id: room?.link ?? '' })).toBe(answer(keeper, 204));
  });

  it('shows who was added to the owner only, and who is blocked to the admin too', async () => {
    const { id, who: ana, owner } = await roomWith('added', 'unlisted', false);
    const boss = await new Visitor().signIn(undefined, 'admin');
    const ben = await new Visitor().signIn();
    await owner.call(r.block, { id, name: ben.name });
    const seen = async (who: Visitor) => {
      const { added, blocked } = await who.call(r.get, { id });
      return { added, blocked };
    };
    expect(await seen(owner)).toEqual({ added: [ana.name], blocked: [ben.name] });
    expect(await seen(boss)).toEqual({ added: [], blocked: [ben.name] });
    expect(await seen(ana)).toEqual({ added: [], blocked: [] });
  });

  it('keeps the owner in, whoever asks [Q-241]', async () => {
    const { id, owner } = await roomWith('owner', 'public', false);
    const boss = await new Visitor().signIn(undefined, 'admin');
    for (const who of [owner, boss]) {
      for (const route of [r.kick, r.block]) {
        expect(await status(who, route, { id, name: owner.name })).toBe(400);
        expect(await status(who, route, { id, name: 'nobody-at-all' })).toBe(404);
      }
    }
    await (await owner.enter(id)).wait('welcome');
  });

  it('does not change the level of a room by the way', async () => {
    const { id, who } = await roomWith('stranger', 'public', true);
    expect(await status(who, r.change, { id, name: 'Mine', visibility: 'private' })).toBe(403);
    expect(await who.call(r.get, { id })).toMatchObject({ name: 'Film night', visibility: 'public' });
  });
});

describe('someone who was added', () => {
  it('stays when the room is made private, and is out at once when they are taken off it [Q-236] [Q-239]', async () => {
    const { id, who: ana, owner } = await roomWith('added', 'unlisted', false);
    const ben = await new Visitor().signIn();
    const boss = await new Visitor().signIn(undefined, 'admin');
    const everyone = [owner, ana, ben, boss];
    const seats = await Promise.all(everyone.map((one) => one.enter(id)));
    await Promise.all(seats.map((seat) => seat.wait('welcome')));
    const [hers, anas, bens, admins] = seats;

    await owner.call(r.change, { id, visibility: 'private' });
    await eventually(() => bens?.closed === CLOSE.removed && admins?.closed === CLOSE.removed);
    await hers?.wait('room.people', (m) => m.people.length === 2);
    expect([hers?.closed, anas?.closed]).toEqual([null, null]);

    await owner.call(r.removePerson, { id, name: ana.name });
    await eventually(() => anas?.closed === CLOSE.removed);
    const homeOf = async (one: Visitor) => (await one.call(r.list, {})).rooms.length;
    expect([await homeOf(ana), await status(ana, r.get, { id })]).toEqual([0, 404]);
    // Open again, it's back on the pages of those who came by its link, and not on hers until she does.
    await owner.call(r.change, { id, visibility: 'unlisted' });
    expect([await homeOf(ben), await homeOf(ana)]).toEqual([1, 0]);
  });

  it('is a visitor like the others again when they are taken off an open one', async () => {
    const { id, who: ana, owner } = await roomWith('visitor', 'unlisted', false);
    const seat = await ana.enter(id);
    await seat.wait('welcome');
    await owner.call(r.addPerson, { id, name: ana.name });
    expect(await owner.call(r.removePerson, { id, name: ana.name })).toEqual({ added: [] });
    expect((await ana.call(r.list, {})).rooms).toHaveLength(1);
    expect(seat.closed).toBeNull();
  });
});

describe('the door', () => {
  it('stays shut for ten minutes to someone who was sent out, and only to them', async () => {
    const { id, who, owner } = await roomWith('visitor', 'public', false);
    const seat = await who.enter(id);
    await seat.wait('welcome');
    await owner.call(r.kick, { id, name: who.name });
    await eventually(() => seat.closed === CLOSE.removed);
    const again = await who.enter(id);
    await eventually(() => again.closed === CLOSE.removed);
    await (await owner.enter(id)).wait('welcome');
  });

  // Whoever is on the way in while they're shut out would arrive just after everyone was sent out.
  it.each(['blocked', 'signed out', 'removed from a private room'])(
    'shuts behind someone %s on the way in',
    async (how) => {
      const { id, who, owner } = await roomWith('added', 'private', false);
      const entering = who.enter(id);
      const [user] = await db.select().from(users).where(eq(users.username, who.name));
      // Only the row changes, as if everyone had been sent out a moment before they arrived.
      const change = {
        blocked: 'UPDATE room_members SET "is" = \'blocked\' WHERE user_id = ?',
        'signed out': 'DELETE FROM sessions WHERE user_id = ?',
        'removed from a private room': 'DELETE FROM room_members WHERE user_id = ?',
      }[how] as string;
      await env.DB.prepare(change).bind(user?.id).run();
      const seat = await entering;
      await eventually(() => seat.closed !== null, 'them to be sent out');
      const inside = (await owner.enter(id)).wait('welcome');
      expect((await inside).people.map((p) => p.account)).toEqual([owner.name]);
    },
  );
});

describe('playlists chosen for a room', () => {
  const T = 1_800_000_000_000;
  const list = (id: string, ownerId: number, visibility: Visibility) =>
    db.insert(playlists).values({ id, ownerId, visibility, name: id, shareKey: `key-${id}`, createdAt: T });

  it('are only those its owner may open, for as long as they may [Q-207, Q-246]', async () => {
    const [olga, ana] = [await new Visitor().signIn('olga'), await new Visitor().signIn('ana')];
    const idOf = async (who: Visitor) => (await who.call(routes.auth.me, {})).viewer?.id ?? 0;
    const [olgaId, anaId] = [await idOf(olga), await idOf(ana)];
    await list('mine', olgaId, 'private');
    for (const level of LEVELS) await list(`ana-${level}`, anaId, level);
    await list('ana-opened', anaId, 'unlisted');
    await db.insert(playlistOpeners).values({ playlistId: 'ana-opened', userId: olgaId, openedAt: T });

    const ids = ['ana-private', 'ana-opened', 'ana-unlisted', 'mine', 'nothing', 'ana-public', 'mine'];
    const room = await olga.room('Film night', { playlists: ids });
    expect(room.playlists).toEqual(['ana-opened', 'mine', 'ana-public']);
    expect((await ana.call(r.get, { id: room.id })).playlists).toEqual(['ana-opened', 'mine', 'ana-public']);

    await db.update(playlists).set({ visibility: 'private' }).where(eq(playlists.id, 'ana-public'));
    expect((await olga.call(r.get, { id: room.id })).playlists).toEqual(['ana-opened', 'mine']);
    expect((await olga.call(r.change, { id: room.id, playlists: ['ana-public', 'mine'] })).playlists).toEqual(['mine']);
    const [row] = await db.select().from(rooms);
    expect(row && (await chosenPlaylists(db, row))).toEqual([{ id: 'mine' }]);
    expect((await olga.call(r.change, { id: room.id, playlists: null })).playlists).toBeNull();
  });
});
