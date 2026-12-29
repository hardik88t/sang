import type { Viewer } from '@sang/protocol';
import { and, eq, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import { roomMembers, rooms } from '../db/schema/index.ts';
import { onTheirPages, type Role, roleOf, type Thing } from './rules.ts';

// Owner: the sign-in thread.

type Is = (typeof roomMembers.$inferSelect)['is'] | null;

/** What someone is to a room. Whoever asks for a room has its link: that is the only way to name one. */
export const roomRole = (viewer: Pick<Viewer, 'id' | 'role'>, room: Thing, is: Is): Role | null =>
  roleOf(viewer, room, is === 'visitor' ? 'opened' : is, true);

/** For a list, joined with the person's own `room_members` row: the rooms on their pages. */
export const roomsOnTheirPages = (viewer: Pick<Viewer, 'id'>): SQL | undefined =>
  and(
    or(eq(roomMembers.is, 'added'), onTheirPages(viewer, rooms, sql`${roomMembers.is} = 'visitor'`)),
    or(isNull(roomMembers.is), ne(roomMembers.is, 'blocked'), eq(rooms.ownerId, viewer.id)),
  );
