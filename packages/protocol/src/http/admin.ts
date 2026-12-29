import * as z from 'zod/mini';
import { Role, Username, Visibility } from '../common.ts';
import { Password } from './auth.ts';
import { RoomRules } from './rooms.ts';
import { route } from './route.ts';

// Owner: the sign-in thread. What only the admin does. Nothing here shows what is in anyone's private
// room, playlist or film.

/** The whole site's switches. A room's own rules can only take away from them. */
export const SiteSettings = z.extend(RoomRules, {
  /** false: only by invite. */
  signUps: z.boolean(),
});
export type SiteSettings = z.infer<typeof SiteSettings>;

export const Account = z.object({
  id: z.number(),
  username: z.string(),
  role: Role,
  /** Films copied for them stay a week, not a day. */
  trusted: z.boolean(),
  createdAt: z.number(),
  /** null: signed in nowhere. */
  seenAt: z.nullable(z.number()),
  devices: z.number(),
});
export type Account = z.infer<typeof Account>;

/** A link that lets someone in, once. It's shown now and never again: only its hash is kept. */
export const NewLink = z.object({
  id: z.string(),
  /** Goes after the site's address: /invite#word */
  path: z.string(),
  expiresAt: z.number(),
});
export type NewLink = z.infer<typeof NewLink>;

/** One that nobody has used yet. */
export const OpenInvite = z.object({ id: z.string(), by: z.string(), createdAt: z.number(), expiresAt: z.number() });
export type OpenInvite = z.infer<typeof OpenInvite>;

/** A room as the admin sees it. One that isn't on their own pages has no name: only whose it is and how many are in it. */
export const AdminRoom = z.object({
  /** To close it by. It opens nothing. */
  id: z.string(),
  owner: z.string(),
  visibility: Visibility,
  inside: z.number(),
  usedAt: z.number(),
  shown: z.nullable(
    z.object({
      /** What its link ends with. */
      link: z.string(),
      name: z.string(),
      people: z.array(z.string()),
      film: z.nullable(z.string()),
    }),
  ),
});
export type AdminRoom = z.infer<typeof AdminRoom>;

/**
 * What Google says to this Sang's key. `none`: there is no key. `trying`: Google is being asked right now. The page has
 * the words for each, and what to do about it. The key itself never leaves the server.
 */
export const KeySays = z.enum([
  'works',
  'none',
  'trying',
  'wrong',
  'site',
  'service',
  'spent',
  'busy',
  'refused',
  'silent',
]);
export type KeySays = z.infer<typeof KeySays>;

/** Where videos may come from. Links, zips and single YouTube videos need nothing, so they always do. */
export const Sources = z.object({
  drive: KeySays,
  /** For playlists: without the key, YouTube tells only their newest 15 videos. */
  youtube: KeySays,
  /** When Google said so. It's asked once in a few minutes at most. */
  triedAt: z.nullable(z.number()),
  /** Films can be kept in Sang. */
  storage: z.boolean(),
});
export type Sources = z.infer<typeof Sources>;

/** What an admin can do that is written down. The page has the words. */
export const Deed = z.enum([
  'person.add',
  'person.trust',
  'person.distrust',
  'person.admin',
  'person.unadmin',
  'person.link',
  'person.signOut',
  'person.remove',
  'invite.make',
  'invite.end',
  'settings.change',
  'room.close',
  'film.mine',
  'film.remove',
  'storage.clear',
]);
export type Deed = z.infer<typeof Deed>;
export const LogEntry = z.object({
  id: z.number(),
  at: z.number(),
  by: z.string(),
  what: Deed,
  /** The account it was about. */
  whom: z.nullable(z.string()),
  detail: z.nullable(z.string()),
});
export type LogEntry = z.infer<typeof LogEntry>;

const admins = { auth: 'admin' } as const;

export const admin = {
  people: route('GET', '/api/admin/people', {
    ...admins,
    /** `q`: part of a name. `after`: the last name of the page before. */
    in: z.object({ q: z.optional(z.string().check(z.maxLength(40))), after: z.optional(z.string()) }),
    out: z.object({ people: z.array(Account), next: z.nullable(z.string()), total: z.number() }),
  }),
  /** An account with a password the admin passes on. */
  addPerson: route('POST', '/api/admin/people', {
    ...admins,
    in: z.object({ username: Username, password: Password }),
    out: z.object({ id: z.number() }),
  }),
  changePerson: route('PATCH', '/api/admin/people/:id', {
    ...admins,
    in: z.object({ trusted: z.optional(z.boolean()), role: z.optional(Role) }),
  }),
  signInLink: route('POST', '/api/admin/people/:id/link', { ...admins, out: NewLink }),
  signOutPerson: route('POST', '/api/admin/people/:id/sign-out', admins),
  removePerson: route('DELETE', '/api/admin/people/:id', admins),

  invites: route('GET', '/api/admin/invites', { ...admins, out: z.object({ invites: z.array(OpenInvite) }) }),
  invite: route('POST', '/api/admin/invites', { ...admins, out: NewLink }),
  endInvite: route('DELETE', '/api/admin/invites/:id', admins),

  settings: route('GET', '/api/admin/settings', { ...admins, out: SiteSettings }),
  changeSettings: route('PATCH', '/api/admin/settings', {
    ...admins,
    in: z.object({
      signUps: z.optional(z.boolean()),
      calls: z.optional(z.boolean()),
      chat: z.optional(z.boolean()),
      maxPeople: z.optional(z.int().check(z.gte(2), z.lte(50))),
      callMax: z.optional(z.int().check(z.gte(2), z.lte(8))),
    }),
    out: SiteSettings,
  }),

  sources: route('GET', '/api/admin/sources', { ...admins, out: Sources }),

  rooms: route('GET', '/api/admin/rooms', { ...admins, out: z.object({ rooms: z.array(AdminRoom) }) }),
  /** Sends everyone out and deletes it. */
  closeRoom: route('DELETE', '/api/admin/rooms/:id', admins),

  log: route('GET', '/api/admin/log', {
    ...admins,
    /** `before`: the last id of the page before. */
    in: z.object({ before: z.optional(z.coerce.number().check(z.int(), z.positive())) }),
    out: z.object({ entries: z.array(LogEntry), next: z.nullable(z.number()) }),
  }),
};
