import type { Viewer } from '@sang/protocol';
import { eq } from 'drizzle-orm';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { sessions, users } from '../db/schema/index.ts';

// Owner: the sign-in thread. This is the smallest thing that works, so the others can build on it.

export const COOKIE = 'sang';

export interface Signed {
  viewer: Viewer | null;
  /** The session's public id. */
  session: string | null;
}
const NOBODY: Signed = { viewer: null, session: null };

export async function hashToken(token: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function readViewer(request: Request, env: Env): Promise<Signed> {
  const token = new RegExp(`(?:^|; )${COOKIE}=([^;]+)`).exec(request.headers.get('cookie') ?? '')?.[1];
  if (!token) return NOBODY;
  const [row] = await database(env)
    .select({
      session: sessions.id,
      expiresAt: sessions.expiresAt,
      id: users.id,
      username: users.username,
      role: users.role,
      trusted: users.trusted,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, await hashToken(token)));
  if (!row || row.expiresAt < Date.now()) return NOBODY;
  const { id, username, role, trusted, session } = row;
  return { viewer: { id, username, role, trusted }, session };
}
