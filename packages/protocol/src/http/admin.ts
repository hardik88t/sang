import * as z from 'zod/mini';
import { route } from './route.ts';

// Owner: the sign-in thread. What only the admin does.

/** A link that lets someone in, once. It's shown now and never again: only its hash is kept. */
export const NewLink = z.object({
  id: z.string(),
  /** Goes after the site's address: /invite#word */
  path: z.string(),
  expiresAt: z.number(),
});
export type NewLink = z.infer<typeof NewLink>;

export const admin = {
  invite: route('POST', '/api/admin/invites', { auth: 'admin', out: NewLink }),
};
