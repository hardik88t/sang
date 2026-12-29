import type { Viewer, Visibility } from '@sang/protocol';

// Owner: the sign-in thread. One place decides who may do what; nobody else looks at `visibility` or `owner_id`.

/** owner: everything. manager: the admin, everything but who gets in. guest: be in it. */
export type RoomRole = 'owner' | 'manager' | 'guest';

export function roomRole(
  viewer: Pick<Viewer, 'id' | 'role'>,
  room: { ownerId: number; visibility: Visibility },
  is: 'visitor' | 'added' | 'blocked' | null,
): RoomRole | null {
  if (room.ownerId === viewer.id) return 'owner';
  if (is === 'blocked') return null;
  if (room.visibility === 'private' && is !== 'added') return null;
  return viewer.role === 'admin' ? 'manager' : 'guest';
}
