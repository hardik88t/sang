import { waitUntil } from 'cloudflare:workers';
import type { Viewer } from '@sang/protocol';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { readCookie } from './cookie.ts';
import { readSession } from './sessions.ts';

export interface Signed {
  viewer: Viewer | null;
  /** The session's public id. */
  session: string | null;
}

/** Who is asking, by their cookie. */
export async function readViewer(request: Request, env: Env): Promise<Signed> {
  const found = await readSession(database(env), readCookie(request), Date.now());
  if (!found) return { viewer: null, session: null };
  if (found.note) waitUntil(found.note());
  return { viewer: found.viewer, session: found.session };
}
