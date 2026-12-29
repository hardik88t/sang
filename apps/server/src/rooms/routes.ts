import { randomId } from '@sang/kit';
import { type RoomRulesOwn, routes, type Viewer } from '@sang/protocol';
import { and, count, eq } from 'drizzle-orm';
import { readViewer } from '../auth/viewer.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { errorResponse, gone, refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { mustBeOurPage } from '../core/request.ts';
import { roomMembers, roomPlaylists, rooms, users } from '../db/schema/index.ts';
import { checkLimit } from '../limits/index.ts';
import { type About, OPEN_HEADER } from './RoomObject.ts';
import { about, cameIn, details, type FoundRoom, findRoom, listRooms, newLink, setMember } from './repo.ts';

const MOST_ROOMS = 30;

const objectOf = (env: Env, key: string) => env.ROOMS.get(env.ROOMS.idFromName(key));

/** Who gets in is the owner's alone; the rest the admin may change too. */
async function mine(db: Db, viewer: Viewer, link: string, what: 'owner' | 'manager'): Promise<FoundRoom> {
  const found = await findRoom(db, viewer, link);
  if (found.role === 'guest' || (what === 'owner' && found.role !== 'owner'))
    refuse('not_allowed', 'Only its owner can change this');
  return found;
}

async function userNamed(db: Db, name: string) {
  const [user] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.username, name.toLowerCase()));
  return user ?? refuse('gone', `There is no @${name} here`);
}

export function roomRoutes(app: App) {
  const r = routes.rooms;

  implement(app, r.list, async ({ db, viewer }) => ({ rooms: await listRooms(db, viewer) }));

  implement(app, r.create, async ({ db, viewer, input }) => {
    const [mineNow] = await db.select({ n: count() }).from(rooms).where(eq(rooms.ownerId, viewer.id));
    if ((mineNow?.n ?? 0) >= MOST_ROOMS) refuse('full', `You have ${MOST_ROOMS} rooms already. Delete one first`);
    const now = Date.now();
    const room = {
      id: randomId(16),
      link: newLink(input.name),
      ownerId: viewer.id,
      name: input.name,
      visibility: input.visibility ?? 'unlisted',
      kept: input.kept ?? true,
      chosen: Boolean(input.playlists),
      maxPeople: input.maxPeople ?? null,
      createdAt: now,
      usedAt: now,
    } as const;
    await db.insert(rooms).values(room);
    if (input.playlists?.length) await setPlaylists(db, room.id, input.playlists);
    return details(db, viewer, await findRoom(db, viewer, room.link));
  });

  implement(app, r.get, async ({ db, viewer, input }) => details(db, viewer, await findRoom(db, viewer, input.id)));

  implement(app, r.change, async ({ env, db, viewer, input }) => {
    const found = await mine(db, viewer, input.id, input.visibility === undefined ? 'manager' : 'owner');
    const { id } = found.room;
    const change = {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.kept === undefined ? {} : { kept: input.kept }),
      ...(input.visibility === undefined ? {} : { visibility: input.visibility }),
      ...(input.maxPeople === undefined ? {} : { maxPeople: input.maxPeople }),
      ...(input.playlists === undefined ? {} : { chosen: input.playlists !== null }),
      ...(input.rules === undefined ? {} : { rules: merged(found.room.rules, input.rules) }),
    };
    if (Object.keys(change).length) await db.update(rooms).set(change).where(eq(rooms.id, id));
    if (input.playlists) await setPlaylists(db, id, input.playlists);
    const now = await findRoom(db, viewer, input.id);
    const object = objectOf(env, id);
    await object.configure(about(now.room));
    if (input.visibility === 'private') await object.keepOnly([now.owner, ...(await details(db, viewer, now)).added]);
    return details(db, viewer, now);
  });

  implement(app, r.remove, async ({ env, db, viewer, input }) => {
    const { room } = await mine(db, viewer, input.id, 'manager');
    await db.delete(rooms).where(eq(rooms.id, room.id));
    await objectOf(env, room.id).close();
    return undefined;
  });

  implement(app, r.newLink, async ({ env, db, viewer, input }) => {
    const { room } = await mine(db, viewer, input.id, 'owner');
    const link = newLink(room.name);
    await db.update(rooms).set({ link }).where(eq(rooms.id, room.id));
    await objectOf(env, room.id).configure(about({ ...room, link }));
    return { id: link };
  });

  implement(app, r.addPerson, async ({ db, viewer, input }) => {
    const found = await mine(db, viewer, input.id, 'owner');
    const user = await userNamed(db, input.name);
    if (user.id !== found.room.ownerId) await setMember(db, found.room.id, user.id, 'added');
    return { added: (await details(db, viewer, found)).added };
  });

  implement(app, r.removePerson, async ({ env, db, viewer, input }) => {
    const found = await mine(db, viewer, input.id, 'owner');
    const user = await userNamed(db, input.name);
    await db
      .delete(roomMembers)
      .where(and(eq(roomMembers.roomId, found.room.id), eq(roomMembers.userId, user.id), eq(roomMembers.is, 'added')));
    if (found.room.visibility === 'private' && user.id !== found.room.ownerId)
      await objectOf(env, found.room.id).remove(user.username);
    return { added: (await details(db, viewer, found)).added };
  });

  implement(app, r.block, async ({ env, db, viewer, input }) => {
    const found = await mine(db, viewer, input.id, 'owner');
    const user = await userNamed(db, input.name);
    if (user.id === found.room.ownerId) refuse('bad_input', 'You can\u2019t block yourself');
    await setMember(db, found.room.id, user.id, 'blocked');
    await objectOf(env, found.room.id).remove(user.username);
    return { blocked: (await details(db, viewer, found)).blocked };
  });

  implement(app, r.unblock, async ({ db, viewer, input }) => {
    const found = await mine(db, viewer, input.id, 'owner');
    const user = await userNamed(db, input.name);
    await db
      .delete(roomMembers)
      .where(
        and(eq(roomMembers.roomId, found.room.id), eq(roomMembers.userId, user.id), eq(roomMembers.is, 'blocked')),
      );
    return { blocked: (await details(db, viewer, found)).blocked };
  });

  app.get('/ws/rooms/:id', async (c) => {
    try {
      const request = c.req.raw;
      if (request.headers.get('upgrade') !== 'websocket')
        return refuse('bad_input', 'This address is for a connection');
      mustBeOurPage(request);
      const { viewer, session } = await readViewer(request, c.env);
      if (!viewer || !session) return refuse('signed_out', 'Sign in first');
      await checkLimit(c.env, 'door', request, viewer);
      const db = database(c.env);
      const { room } = await findRoom(db, viewer, c.req.param('id') ?? gone('room'));
      c.executionCtx.waitUntil(cameIn(db, room, viewer));
      const open: { about: About; caller: object } = {
        about: about(room),
        caller: { account: viewer.username, name: viewer.username, session },
      };
      // A new request: nothing the page sent goes along, least of all this header.
      return await objectOf(c.env, room.id).fetch('https://room/', {
        headers: { upgrade: 'websocket', [OPEN_HEADER]: encodeURIComponent(JSON.stringify(open)) },
      });
    } catch (error) {
      return errorResponse(error, 'GET /ws/rooms/:id');
    }
  });
}

function merged(own: RoomRulesOwn, change: { [K in keyof RoomRulesOwn]?: RoomRulesOwn[K] | null }): RoomRulesOwn {
  return Object.fromEntries(Object.entries({ ...own, ...change }).filter(([, v]) => v !== null && v !== undefined));
}

async function setPlaylists(db: Db, roomId: string, ids: string[]) {
  const old = db.delete(roomPlaylists).where(eq(roomPlaylists.roomId, roomId));
  if (!ids.length) return void (await old);
  await db.batch([
    old,
    db.insert(roomPlaylists).values(ids.slice(0, 50).map((playlistId, position) => ({ roomId, playlistId, position }))),
  ]);
}
