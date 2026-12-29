import { randomId } from '@sang/kit';
import { type Role, routes, Username } from '@sang/protocol';
import { SITE_RULES } from '@sang/room';
import { count, eq } from 'drizzle-orm';
import * as z from 'zod/mini';
import { database } from '../core/db.ts';
import { errorResponse, refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { mustBeOurPage, readJson } from '../core/request.ts';
import { sessions, users } from '../db/schema/index.ts';
import { COOKIE, hashToken } from './viewer.ts';

// Owner: the sign-in thread.

export function authRoutes(app: App) {
  implement(app, routes.auth.me, async ({ env, db, viewer }) => {
    const [people] = await db.select({ n: count() }).from(users);
    return {
      viewer,
      first: people?.n === 0,
      signUps: false,
      site: SITE_RULES,
      has: { storage: Boolean(env.FILMS), drive: Boolean(env.DRIVE_KEY), youtube: true },
      version: env.VERSION,
    };
  });

  // A name is enough on a developer's own machine and in tests. The live site never has DEV_SIGN_IN.
  app.post('/api/dev/sign-in', async (c) => {
    try {
      if (c.env.DEV_SIGN_IN !== 'yes') return refuse('gone', 'Not here');
      mustBeOurPage(c.req.raw);
      const { username, role } = z.parse(
        z.object({ username: Username, role: z.optional(z.enum(['admin', 'user'])) }),
        await readJson(c.req.raw),
      );
      const db = database(c.env);
      const now = Date.now();
      await db
        .insert(users)
        .values({ username, passHash: '-', role: (role ?? 'user') satisfies Role, createdAt: now })
        .onConflictDoNothing();
      const [user] = await db.select().from(users).where(eq(users.username, username));
      if (!user) throw new Error('The account was not made');
      const token = randomId(32);
      await db.insert(sessions).values({
        id: randomId(8),
        tokenHash: await hashToken(token),
        userId: user.id,
        device: 'development',
        createdAt: now,
        seenAt: now,
        expiresAt: now + 30 * 24 * 3600_000,
      });
      return Response.json(
        { ok: true },
        { headers: { 'set-cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` } },
      );
    } catch (error) {
      return errorResponse(error, 'POST /api/dev/sign-in');
    }
  });
}
