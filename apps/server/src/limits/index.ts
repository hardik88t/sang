import type { Limit, Viewer } from '@sang/protocol';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import { addressKey, clientAddress } from './address.ts';

// How often things may be asked for. Cloudflare counts these itself, at each of its locations and
// roughly: they stop a script, not the sixty-first press. What must be exact is counted in the
// database (attempts.ts).

/** Per minute. The same numbers stand in wrangler.jsonc; a test compares them. */
export const PER_MINUTE: Record<Limit, number> = { signIn: 20, door: 60, write: 120, lookup: 60, relay: 30 };
export const BINDING = {
  signIn: 'LIMIT_SIGN_IN',
  door: 'LIMIT_DOOR',
  write: 'LIMIT_WRITE',
  lookup: 'LIMIT_LOOKUP',
  relay: 'LIMIT_RELAY',
} as const satisfies Record<Limit, keyof Env>;

/**
 * Throws `slow_down` when this person or address did this too often. `weight`: how much this one
 * counts, so that adding twenty links is twenty lookups.
 */
export async function checkLimit(
  env: Env,
  limit: Limit,
  request: Request,
  viewer: Pick<Viewer, 'id'> | null,
  weight = 1,
): Promise<void> {
  // Signing in is counted by address whoever is signed in already: an account must not be a way to guess at others.
  const key = viewer && limit !== 'signIn' ? `user:${viewer.id}` : `address:${addressKey(clientAddress(request))}`;
  const { success } = await env[BINDING[limit]].limit({ key, delta: weight });
  if (!success) refuse('slow_down', 'That was a lot at once. Wait a minute and try again', { wait: 60 });
}
