import { randomId } from '@sang/kit';
import type { RoomCard, RoomDetails, RoomRules, Viewer } from '@sang/protocol';
import { and, count, desc, eq, exists, inArray, type SQL, sql } from 'drizzle-orm';
import { roomRole, roomsOnTheirPages } from '../access/rooms.ts';
import { may, onTheirPages, type Role } from '../access/rules.ts';
import { readSettings } from '../admin/settings.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { gone, refuse } from '../core/errors.ts';
import {
  playlistOpeners,
  playlists,
  type RoomNow,
  roomMembers,
  roomPlaylists,
  rooms,
  users,
} from '../db/schema/index.ts';
import type { About } from './RoomObject.ts';

export type RoomRow = typeof rooms.$inferSelect;
export interface FoundRoom {
  room: RoomRow;
  owner: string;
  role: Role;
}
const MOST_LISTED = 100;
const MOST_PLAYLISTS = 50;
/** People added to one room, or blocked in it. */
const MOST_NAMED = 200;

/** The end of a room's address: its name, so people know what a link is, and letters nobody can guess. */
export function newLink(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '');
  return `${slug || 'room'}-${randomId(8)}`;
}

/** What this person is to the room: join it on `room_members`. */
export const ownRow = (viewer: Pick<Viewer, 'id'>) =>
  and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, viewer.id));

/** The room behind a link, if this person may be in it. */
export async function findRoom(db: Db, viewer: Viewer, link: string): Promise<FoundRoom> {
  const [row] = await db
    .select({ room: rooms, owner: users.username, is: roomMembers.is })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, ownRow(viewer))
    .where(eq(rooms.link, link));
  const role = row && roomRole(viewer, row.room, row.is);
  return row && role ? { room: row.room, owner: row.owner, role } : gone('room');
}

/** What someone is to a room at this moment, asked by its lasting id. */
export async function roleNow(db: Db, viewer: Pick<Viewer, 'id' | 'role'>, roomId: string): Promise<Role | null> {
  const [row] = await db
    .select({ room: rooms, is: roomMembers.is })
    .from(rooms)
    .leftJoin(roomMembers, ownRow(viewer))
    .where(eq(rooms.id, roomId));
  return row ? roomRole(viewer, row.room, row.is) : null;
}

/** Yours, those you were added to, those you have been in and may still enter, and the public ones. */
export async function listRooms(db: Db, viewer: Viewer): Promise<RoomCard[]> {
  const rows = await db
    .select({ room: rooms, owner: users.username })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, ownRow(viewer))
    .where(roomsOnTheirPages(viewer))
    .orderBy(desc(rooms.usedAt))
    .limit(MOST_LISTED);
  return rows.map(({ room, owner }) => toCard(room, room.ownerId === viewer.id ? null : owner));
}

/** Without its key, which is only for those inside. */
const cardFilm = ({ title, thumb, playing }: NonNullable<RoomCard['film']>) => ({ title, thumb, playing });

const toCard = (room: RoomRow, owner: string | null): RoomCard => ({
  id: room.link,
  name: room.name,
  visibility: room.visibility,
  owner,
  kept: room.kept,
  maxPeople: room.maxPeople,
  people: room.now.people,
  film: room.now.film && cardFilm(room.now.film),
  usedAt: room.usedAt,
});

export async function details(db: Db, viewer: Viewer, { room, owner, role }: FoundRoom): Promise<RoomDetails> {
  const site = await readSettings(db);
  const [people, chosen] = await db.batch([
    db
      .select({ name: users.username, is: roomMembers.is })
      .from(roomMembers)
      .innerJoin(users, eq(users.id, roomMembers.userId))
      .where(and(eq(roomMembers.roomId, room.id), inArray(roomMembers.is, ['added', 'blocked'])))
      .orderBy(users.username),
    chosenPlaylists(db, room),
  ]);
  // A guest sees the room, not who else may enter it.
  const named = (is: 'added' | 'blocked', mayLook: boolean) =>
    mayLook ? people.filter((p) => p.is === is).map((p) => p.name) : [];
  return {
    ...toCard(room, room.ownerId === viewer.id ? null : owner),
    role,
    rules: room.rules,
    site,
    playlists: room.chosen ? chosen.map((p) => p.id) : null,
    added: named('added', may('room', role, 'people')),
    blocked: named('blocked', may('room', role, 'block')),
  };
}

/** The playlists chosen for a room. One that its owner may no longer open isn't there for the others either. */
export const chosenPlaylists = (db: Db, room: Pick<RoomRow, 'id' | 'ownerId'>) =>
  db
    .select({ id: playlists.id })
    .from(roomPlaylists)
    .innerJoin(playlists, eq(playlists.id, roomPlaylists.playlistId))
    .where(and(eq(roomPlaylists.roomId, room.id), theirPlaylists(db, room.ownerId)))
    .orderBy(roomPlaylists.position);

/** Chooses them, in this order. Those the owner may not open are left out. */
export async function choosePlaylists(db: Db, room: Pick<RoomRow, 'id' | 'ownerId'>, ids: string[]) {
  const asked = [...new Set(ids)].slice(0, MOST_PLAYLISTS);
  const theirs = asked.length
    ? await db
        .select({ id: playlists.id })
        .from(playlists)
        .where(and(inArray(playlists.id, asked), theirPlaylists(db, room.ownerId)))
    : [];
  const may = new Set(theirs.map((p) => p.id));
  const rows = asked
    .filter((id) => may.has(id))
    .map((playlistId, position) => ({ roomId: room.id, playlistId, position }));
  const old = db.delete(roomPlaylists).where(eq(roomPlaylists.roomId, room.id));
  await (rows.length ? db.batch([old, db.insert(roomPlaylists).values(rows)]) : old);
}

const theirPlaylists = (db: Db, userId: number) =>
  onTheirPages(
    { id: userId },
    playlists,
    exists(
      db
        .select({ one: playlistOpeners.playlistId })
        .from(playlistOpeners)
        .where(and(eq(playlistOpeners.playlistId, playlists.id), eq(playlistOpeners.userId, userId))),
    ),
  );

export const about = (room: RoomRow, site: RoomRules): About => ({
  key: room.id,
  kept: room.kept,
  config: { id: room.link, name: room.name, site, own: room.rules, maxPeople: room.maxPeople },
});

/** What someone is to a room, in one row: being added ends being blocked, and the other way round. */
export async function setMember(db: Db, roomId: string, userId: number, is: 'added' | 'blocked') {
  const changedAt = Date.now();
  const [named] = await db
    .select({ n: count() })
    .from(roomMembers)
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.is, is)));
  if ((named?.n ?? 0) >= MOST_NAMED) refuse('full', `That is ${MOST_NAMED} people already`);
  await db
    .insert(roomMembers)
    .values({ roomId, userId, is, changedAt })
    .onConflictDoUpdate({ target: [roomMembers.userId, roomMembers.roomId], set: { is, changedAt } });
}

/** They are in now: the room stays in their list. */
export async function cameIn(db: Db, room: RoomRow, viewer: Viewer) {
  const now = Date.now();
  const used = db.update(rooms).set({ usedAt: now }).where(eq(rooms.id, room.id));
  if (room.ownerId === viewer.id) return void (await used);
  await db.batch([
    used,
    db
      .insert(roomMembers)
      .values({ roomId: room.id, userId: viewer.id, is: 'visitor', openedAt: now, changedAt: now })
      .onConflictDoUpdate({ target: [roomMembers.userId, roomMembers.roomId], set: { openedAt: now } }),
  ]);
}

const byKey = (key: string): SQL => eq(rooms.id, key);
export async function writeNow(env: Env, key: string, now: RoomNow) {
  await database(env).update(rooms).set({ now, usedAt: Date.now() }).where(byKey(key));
}
export async function forgetRoom(env: Env, key: string) {
  await database(env)
    .delete(rooms)
    .where(and(byKey(key), sql`${rooms.kept} = 0`));
}
