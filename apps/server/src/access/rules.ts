import type { Viewer, Visibility } from '@sang/protocol';
import { type AnyColumn, and, eq, or, type SQL, sql } from 'drizzle-orm';
import { refuse } from '../core/errors.ts';

// Owner: the sign-in thread. Who may see and do what: the whole rule. Nobody else looks at
// `visibility` or `owner_id`. The files beside this one load what someone is to a thing and ask here.
//
//   public    on everybody's pages
//   unlisted  opens for whoever has its link, and is on their pages from then on
//   private   its owner's, and for a room the people they added. Not the admin's either.

/** owner: everything. manager: the admin, who keeps order but never decides who sees something. guest: open it. */
export type Role = 'owner' | 'manager' | 'guest';

/** The least one must be. */
const NEEDS = {
  room: {
    open: 'guest',
    change: 'manager',
    remove: 'manager',
    kick: 'manager',
    block: 'manager',
    level: 'owner',
    people: 'owner',
    playlists: 'owner',
    link: 'owner',
  },
  playlist: { open: 'guest', change: 'manager', remove: 'manager', level: 'owner', link: 'owner' },
  video: { open: 'guest', remove: 'manager', change: 'owner', level: 'owner', link: 'owner' },
} as const satisfies Record<string, Record<string, Role>>;
type Needs = typeof NEEDS;
export type Kind = keyof Needs;
export type Action<K extends Kind = Kind> = keyof Needs[K] & string;

const RANK: Record<Role, number> = { guest: 1, manager: 2, owner: 3 };

export const may = <K extends Kind>(kind: K, role: Role | null, action: Action<K>): boolean =>
  role !== null && RANK[role] >= RANK[(NEEDS[kind] as Record<string, Role>)[action] ?? 'owner'];

/** Says no to someone who may see the thing. For someone who may not, it isn't there: `gone()`. */
export function must<K extends Kind>(kind: K, role: Role, action: Action<K>): void {
  if (may(kind, role, action)) return;
  refuse(
    'not_allowed',
    may(kind, 'manager', action) ? 'Only its owner or the admin can do this' : 'Only its owner can do this',
  );
}

/** What someone is to a thing besides owning it. `opened`: came in by its link once. Only rooms have the other two. */
export type Tie = 'opened' | 'added' | 'blocked' | null;
export interface Thing {
  ownerId: number;
  visibility: Visibility;
}

/** What someone is to a thing; null: for them it isn't there. `byLink`: they have its link in hand. */
export function roleOf(viewer: Pick<Viewer, 'id' | 'role'>, thing: Thing, tie: Tie, byLink: boolean): Role | null {
  if (thing.ownerId === viewer.id) return 'owner';
  if (tie === 'blocked') return null;
  const opens =
    tie === 'added' ||
    thing.visibility === 'public' ||
    // Anything but a level we know counts as private.
    (thing.visibility === 'unlisted' && (byLink || tie === 'opened'));
  if (!opens) return null;
  return viewer.role === 'admin' ? 'manager' : 'guest';
}

/** The same rule for a list: the things on this person's own pages. `opened`: is true for those they opened by link. */
export const onTheirPages = (
  viewer: Pick<Viewer, 'id'>,
  thing: { ownerId: AnyColumn; visibility: AnyColumn },
  opened: SQL,
): SQL =>
  sql`(${or(
    eq(thing.ownerId, viewer.id),
    eq(thing.visibility, 'public'),
    and(eq(thing.visibility, 'unlisted'), opened),
  )})`;
