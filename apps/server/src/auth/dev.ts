import { Role, Username } from '@sang/protocol';
import { eq } from 'drizzle-orm';
import * as z from 'zod/mini';
import { database } from '../core/db.ts';
import { errorResponse, refuse } from '../core/errors.ts';
import type { App } from '../core/implement.ts';
import { mustBeOurPage, readJson } from '../core/request.ts';
import { sessions, users } from '../db/schema/index.ts';
import { sessionCookie } from './cookie.ts';
import { hashPassword } from './password.ts';
import { newSession } from './sessions.ts';

/** A name is enough on a developer's own machine and in tests. The live site never has DEV_SIGN_IN. */
export function devRoutes(app: App) {
  app.post('/api/dev/sign-in', async (c) => {
    try {
      if (c.env.DEV_SIGN_IN !== 'yes') return refuse('gone', 'Not here');
      mustBeOurPage(c.req.raw);
      const { username, role, password } = z.parse(
        z.object({ username: Username, role: z.optional(Role), password: z.optional(z.string()) }),
        await readJson(c.req.raw),
      );
      const db = database(c.env);
      const now = Date.now();
      // Without a password it's a hash that none fits, so such an account opens only here.
      const passHash = password ? await hashPassword(password) : '-';
      await db
        .insert(users)
        .values({ username, passHash, role: role ?? 'user', createdAt: now })
        .onConflictDoNothing();
      const [user] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
      if (!user) throw new Error('The account was not made');
      const { word, row } = await newSession(user.id, 'development', now);
      await db.insert(sessions).values(row);
      return Response.json({ ok: true }, { headers: { 'set-cookie': sessionCookie(new URL(c.req.url), word) } });
    } catch (error) {
      return errorResponse(error, 'POST /api/dev/sign-in');
    }
  });
}
