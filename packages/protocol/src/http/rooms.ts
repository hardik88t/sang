import type { Said } from '@sang/words';
import * as z from 'zod/mini';
import { typedName, Username, Visibility } from '../common.ts';
import { route } from './route.ts';

/** A room's own rules. They only narrow what the site allows; a missing one follows the site. */
export const RoomRulesOwn = z.object({
  calls: z.optional(z.boolean()),
  chat: z.optional(z.boolean()),
  /** People in one call. */
  callMax: z.optional(z.int().check(z.gte(2), z.lte(8))),
});
export type RoomRulesOwn = z.infer<typeof RoomRulesOwn>;

/** What holds in a room: the site's switches narrowed by its own rules. */
export const RoomRules = z.object({
  calls: z.boolean(),
  chat: z.boolean(),
  callMax: z.number(),
  maxPeople: z.number(),
});
export type RoomRules = z.infer<typeof RoomRules>;

export const RoomCard = z.object({
  /** What its link ends with. */
  id: z.string(),
  name: z.string(),
  visibility: Visibility,
  /** Whose it is; null: yours. */
  owner: z.nullable(z.string()),
  /** false: it goes away once it has been empty for 15 minutes. */
  kept: z.boolean(),
  maxPeople: z.nullable(z.number()),
  /** Usernames in it now. */
  people: z.array(z.string()),
  film: z.nullable(z.object({ title: z.string(), thumb: z.nullable(z.string()), playing: z.boolean() })),
  usedAt: z.number(),
});
export type RoomCard = z.infer<typeof RoomCard>;

export const RoomDetails = z.extend(RoomCard, {
  /** `manager` is the admin: all but who gets in, the link and the playlists. */
  role: z.enum(['owner', 'manager', 'guest']),
  rules: RoomRulesOwn,
  /** What the site allows, so the page can show what's left to choose. */
  site: RoomRules,
  /** Playlists shared here; null: everyone sees their own. */
  playlists: z.nullable(z.array(z.string())),
  added: z.array(z.string()),
  blocked: z.array(z.string()),
});
export type RoomDetails = z.infer<typeof RoomDetails>;

const RoomName = typedName(40, 'Give the room a name');
/** A new room holds this many, unless it says otherwise or the site allows fewer. */
export const NEW_ROOM_PEOPLE = 4;
const MaxPeople = z.nullable(z.int().check(z.gte(2, 'A room holds 2 people or more' satisfies Said)));

export const rooms = {
  list: route('GET', '/api/rooms', { out: z.object({ rooms: z.array(RoomCard) }) }),
  create: route('POST', '/api/rooms', {
    in: z.object({
      name: RoomName,
      kept: z.optional(z.boolean()),
      visibility: z.optional(Visibility),
      maxPeople: z.optional(MaxPeople),
      playlists: z.optional(z.nullable(z.array(z.string()))),
    }),
    out: RoomDetails,
  }),
  get: route('GET', '/api/rooms/:id', { limit: 'door', out: RoomDetails }),
  change: route('PATCH', '/api/rooms/:id', {
    in: z.object({
      name: z.optional(RoomName),
      kept: z.optional(z.boolean()),
      visibility: z.optional(Visibility),
      maxPeople: z.optional(MaxPeople),
      /** Only the ones given change; null goes back to the site's. */
      rules: z.optional(
        z.object({
          calls: z.optional(z.nullable(z.boolean())),
          chat: z.optional(z.nullable(z.boolean())),
          callMax: z.optional(z.nullable(z.int().check(z.gte(2), z.lte(8)))),
        }),
      ),
      playlists: z.optional(z.nullable(z.array(z.string()))),
    }),
    out: RoomDetails,
  }),
  remove: route('DELETE', '/api/rooms/:id'),
  /** The old link stops working. Whoever is in stays, and whoever has been in finds the room in their list. */
  newLink: route('POST', '/api/rooms/:id/link', { out: z.object({ id: z.string() }) }),
  addPerson: route('PUT', '/api/rooms/:id/people/:name', { out: z.object({ added: z.array(Username) }) }),
  removePerson: route('DELETE', '/api/rooms/:id/people/:name', { out: z.object({ added: z.array(Username) }) }),
  /** Sends them out for ten minutes. */
  kick: route('POST', '/api/rooms/:id/people/:name/kick'),
  /** Sends them out for good. The admin may too. */
  block: route('PUT', '/api/rooms/:id/blocks/:name', { out: z.object({ blocked: z.array(Username) }) }),
  unblock: route('DELETE', '/api/rooms/:id/blocks/:name', { out: z.object({ blocked: z.array(Username) }) }),
};
