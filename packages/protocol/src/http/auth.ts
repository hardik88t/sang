import * as z from 'zod/mini';
import { Role } from '../common.ts';
import { RoomRules } from './rooms.ts';
import { route } from './route.ts';

// Owner: the sign-in thread. This is the smallest start the others need.

export const Viewer = z.object({ id: z.number(), username: z.string(), role: Role, trusted: z.boolean() });
export type Viewer = z.infer<typeof Viewer>;

export const Me = z.object({
  viewer: z.nullable(Viewer),
  /** No account here yet: the first one is the admin. */
  first: z.boolean(),
  signUps: z.boolean(),
  site: RoomRules,
  /** What this Sang is set up for. */
  has: z.object({ storage: z.boolean(), drive: z.boolean(), youtube: z.boolean() }),
  version: z.string(),
});
export type Me = z.infer<typeof Me>;

export const auth = {
  me: route('GET', '/api/me', { auth: 'none', out: Me }),
};
