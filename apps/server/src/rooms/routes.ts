import { randomId } from '@sang/kit';
import { NEW_ROOM_PEOPLE, type RoomRulesOwn, routes, type Viewer } from '@sang/protocol';
import { and, count, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { type Action, must } from '../access/rules.ts';
import { readSettings } from '../admin/settings.ts';
import { readViewer } from '../auth/viewer.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { gone, refuse, socketRefusal } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { mustBeOurPage } from '../core/request.ts';
import { roomMembers, rooms, users } from '../db/schema/index.ts';
import { libraryChanged, peopleIn } from '../library/changed.ts';
import { checkLimit } from '../limits/index.ts';
import { type About, OPEN_HEADER } from './RoomObject.ts';
import {
  about,
  cameIn,
  choosePlaylists,
  details,
  type FoundRoom,
  findRoom,
  listRooms,
  newLink,
  type RoomRow,
  roleNow,
  setMember,
} from './repo.ts';

const MOST_ROOMS = 30;
const KICK = 10 * 60_000;
const DAY = 24 * 3600_000;

const objectOf = (env: Env, key: string) => env.ROOMS.get(env.ROOMS.idFromName(key));

/** The room, if this person may do all of this to it. */
async function roomFor(db: Db, viewer: Viewer, link: string, ...actions: Action<'room'>[]): Promise<FoundRoom> {
  const found = await findRoom(db, viewer, link);
  for (const action of actions) must('room', found.role, action);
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
    const now = Date.now();
    const mine = eq(rooms.ownerId, viewer.id);
    const [, [mineNow]] = await db.batch([
      // A room that isn't kept goes by itself once everyone has left. One that nobody ever came into can't.
      db
        .delete(rooms)
        .where(and(mine, eq(rooms.kept, false), lt(rooms.usedAt, now - DAY), sql`${rooms.now} ->> '$.people' = '[]'`)),
      db.select({ n: count() }).from(rooms).where(mine),
    ]);
    if ((mineNow?.n ?? 0) >= MOST_ROOMS) refuse('full', `You have ${MOST_ROOMS} rooms already. Delete one first`);
    const room = {
      id: randomId(16),
      link: newLink(input.name),
      ownerId: viewer.id,
      name: input.name,
      visibility: input.visibility ?? 'unlisted',
      kept: input.kept ?? true,
      chosen: Boolean(input.playlists),
      maxPeople: input.maxPeople === undefined ? NEW_ROOM_PEOPLE : input.maxPeople,
      createdAt: now,
      usedAt: now,
    } as const;
    await db.insert(rooms).values(room);
    if (input.playlists?.length) await choosePlaylists(db, room, input.playlists);
    return details(db, viewer, await findRoom(db, viewer, room.link));
  });

  implement(app, r.get, async ({ db, viewer, input }) => details(db, viewer, await findRoom(db, viewer, input.id)));

  implement(app, r.change, async ({ env, db, viewer, input, later }) => {
    const found = await roomFor(
      db,
      viewer,
      input.id,
      'change',
      ...(input.visibility === undefined ? [] : (['level'] as const)),
      ...(input.playlists === undefined ? [] : (['playlists'] as const)),
    );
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
    if (input.playlists) await choosePlaylists(db, found.room, input.playlists);
    if (input.playlists !== undefined) libraryChanged({ env, later }, ...(await peopleIn(db, id)));
    const now = await findRoom(db, viewer, input.id);
    const object = objectOf(env, id);
    await object.configure(about(now.room, await readSettings(db)));
    if (input.visibility === 'private') await object.keepOnly([now.owner, ...(await details(db, viewer, now)).added]);
    return details(db, viewer, now);
  });

  implement(app, r.remove, async ({ env, db, viewer, input }) => {
    const { room } = await roomFor(db, viewer, input.id, 'remove');
    await db.delete(rooms).where(eq(rooms.id, room.id));
    await objectOf(env, room.id).close();
    return undefined;
  });

  implement(app, r.newLink, async ({ env, db, viewer, input }) => {
    const { room } = await roomFor(db, viewer, input.id, 'link');
    const link = newLink(room.name);
    await db.update(rooms).set({ link }).where(eq(rooms.id, room.id));
    await objectOf(env, room.id).configure(about({ ...room, link }, await readSettings(db)));
    return { id: link };
  });

  implement(app, r.addPerson, async ({ db, viewer, input }) => {
    const found = await roomFor(db, viewer, input.id, 'people');
    const user = await userNamed(db, input.name);
    if (user.id !== found.room.ownerId) await setMember(db, found.room.id, user.id, 'added');
    return { added: (await details(db, viewer, found)).added };
  });

  implement(app, r.removePerson, async ({ env, db, viewer, input }) => {
    const found = await roomFor(db, viewer, input.id, 'people');
    const user = await userNamed(db, input.name);
    const added = and(
      eq(roomMembers.roomId, found.room.id),
      eq(roomMembers.userId, user.id),
      eq(roomMembers.is, 'added'),
    );
    const isPrivate = found.room.visibility === 'private';
    // Whoever came in by the link of an open room is still one of its visitors, and may be in it now.
    if (!isPrivate)
      await db
        .update(roomMembers)
        .set({ is: 'visitor' })
        .where(and(added, isNotNull(roomMembers.openedAt)));
    await db.delete(roomMembers).where(added);
    if (isPrivate && user.id !== found.room.ownerId) await objectOf(env, found.room.id).remove(user.username);
    return { added: (await details(db, viewer, found)).added };
  });

  implement(app, r.kick, async ({ env, db, viewer, input }) => {
    const found = await roomFor(db, viewer, input.id, 'kick');
    const user = await userNamed(db, input.name);
    if (user.id === found.room.ownerId) refuse('bad_input', 'The owner can\u2019t be sent out');
    await objectOf(env, found.room.id).kick(user.username, KICK);
    return undefined;
  });

  implement(app, r.block, async ({ env, db, viewer, input }) => {
    const found = await roomFor(db, viewer, input.id, 'block');
    const user = await userNamed(db, input.name);
    if (user.id === found.room.ownerId) refuse('bad_input', 'The owner can\u2019t be blocked');
    await setMember(db, found.room.id, user.id, 'blocked');
    await objectOf(env, found.room.id).remove(user.username);
    return { blocked: (await details(db, viewer, found)).blocked };
  });

  implement(app, r.unblock, async ({ db, viewer, input }) => {
    const found = await roomFor(db, viewer, input.id, 'block');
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
      const open: { about: About; caller: object } = {
        about: about(room, await readSettings(db)),
        caller: { account: viewer.username, name: viewer.username, session },
      };
      // A new request: nothing the page sent goes along, least of all this header.
      const answer = await objectOf(c.env, room.id).fetch('https://room/', {
        headers: { upgrade: 'websocket', [OPEN_HEADER]: encodeURIComponent(JSON.stringify(open)) },
      });
      c.executionCtx.waitUntil(afterEntering(c.env, request, room, viewer, session));
      return answer;
    } catch (error) {
      return socketRefusal(error, 'GET /ws/rooms/:id');
    }
  });
}

/**
 * Notes that they came in, then looks once more whether they may. Someone who is signed out, blocked
 * or removed while they are on their way in would otherwise arrive just after everyone was sent out.
 */
async function afterEntering(env: Env, request: Request, room: RoomRow, viewer: Viewer, session: string) {
  const db = database(env);
  await cameIn(db, room, viewer);
  const [now, role] = await Promise.all([readViewer(request, env), roleNow(db, viewer, room.id)]);
  if (now.session !== session) await objectOf(env, room.id).endSockets({ account: viewer.username, session });
  else if (!role) await objectOf(env, room.id).remove(viewer.username);
}

function merged(own: RoomRulesOwn, change: { [K in keyof RoomRulesOwn]?: RoomRulesOwn[K] | null }): RoomRulesOwn {
  return Object.fromEntries(Object.entries({ ...own, ...change }).filter(([, v]) => v !== null && v !== undefined));
}
