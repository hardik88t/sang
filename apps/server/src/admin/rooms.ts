import type { AdminRoom, SiteSettings, Viewer } from '@sang/protocol';
import { desc, eq, gt, or, sql } from 'drizzle-orm';
import { roomsOnTheirPages } from '../access/rooms.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { roomMembers, rooms, users } from '../db/schema/index.ts';
import { about, ownRow } from '../rooms/repo.ts';

const MOST_LISTED = 200;
/** A room writes down who is in it a few seconds late. */
const JUST_NOW = 60_000;
const AT_ONCE = 40;

const inside = sql<number>`json_array_length(${rooms.now}, '$.people')`;

/** Every room there is, those with people in them first. One the admin couldn't open says only whose it is. */
export async function everyRoom(db: Db, viewer: Viewer): Promise<AdminRoom[]> {
  const rows = await db
    .select({ room: rooms, owner: users.username, inside, shown: sql<number>`${roomsOnTheirPages(viewer)}` })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, ownRow(viewer))
    .orderBy(desc(sql`${inside} > 0`), desc(rooms.usedAt))
    .limit(MOST_LISTED);
  return rows.map(({ room, owner, inside, shown }) => ({
    id: room.id,
    owner,
    visibility: room.visibility,
    inside,
    usedAt: room.usedAt,
    shown: shown
      ? { link: room.link, name: room.name, people: room.now.people, film: room.now.film?.title ?? null }
      : null,
  }));
}

/** Deletes a room and sends everyone out. The name of one they could open, for the log. */
export async function closeRoom(env: Env, viewer: Viewer, id: string) {
  const db = database(env);
  const [room] = await db
    .select({ name: rooms.name, owner: users.username, shown: sql<number>`${roomsOnTheirPages(viewer)}` })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, ownRow(viewer))
    .where(eq(rooms.id, id));
  if (!room) return null;
  await db.delete(rooms).where(eq(rooms.id, id));
  await env.ROOMS.get(env.ROOMS.idFromName(id)).close();
  return { owner: room.owner, name: room.shown ? room.name : null };
}

/** Tells the rooms that are in use what the site allows now. The others hear it when someone comes in. */
export async function tellRooms(env: Env, site: SiteSettings): Promise<void> {
  const inUse = await database(env)
    .select()
    .from(rooms)
    .where(or(sql`${inside} > 0`, gt(rooms.usedAt, Date.now() - JUST_NOW)));
  for (let i = 0; i < inUse.length; i += AT_ONCE) {
    const some = inUse.slice(i, i + AT_ONCE);
    await Promise.allSettled(some.map((r) => env.ROOMS.get(env.ROOMS.idFromName(r.id)).configure(about(r, site))));
  }
}
