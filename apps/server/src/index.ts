import { Hono } from 'hono';
import { adminRoutes } from './admin/routes.ts';
import { devRoutes } from './auth/dev.ts';
import { authRoutes } from './auth/routes.ts';
import type { Env } from './core/env.ts';
import { errorResponse, Refused } from './core/errors.ts';
import { pageHeaders } from './core/headers.ts';
import type { App } from './core/implement.ts';
import { filmRoutes } from './films/routes.ts';
import { storageRoutes } from './kept/admin-routes.ts';
import { doChores } from './kept/chores.ts';
import { keptRoutes } from './kept/routes.ts';
import { playlistRoutes } from './library/playlist-routes.ts';
import { soundRoutes } from './library/sound-routes.ts';
import { videoRoutes } from './library/video-routes.ts';
import { phoneRoutes } from './phone/routes.ts';
import { roomRoutes } from './rooms/routes.ts';
import { userRoutes } from './users/notify.ts';

export { ConverterBucket } from './kept/ConverterBucket.ts';
export { FilmJob } from './kept/FilmJob.ts';
export { RoomObject } from './rooms/RoomObject.ts';
export { UserChannel } from './users/UserChannel.ts';

const app: App = new Hono<{ Bindings: Env }>();

authRoutes(app);
devRoutes(app);
adminRoutes(app);
roomRoutes(app);
videoRoutes(app);
playlistRoutes(app);
soundRoutes(app);
filmRoutes(app);
keptRoutes(app);
storageRoutes(app);
userRoutes(app);
phoneRoutes(app);

// Is it up, and does it reach its database? The deploy asks this before it calls itself done.
app.get('/api/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT id FROM users LIMIT 1').all();
    return Response.json({ ok: true, version: c.env.VERSION }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, 'GET /api/health');
  }
});
app.get('/version.json', (c) =>
  Response.json({ version: c.env.VERSION }, { headers: { 'cache-control': 'no-store' } }),
);

// The last four get here only when there is no such file, as for a page that is older than this Sang.
// Answered with the page, as other addresses are, a browser would keep that as its script for a year.
const NOTHING = [
  '/api/*',
  '/ws/*',
  '/app/*',
  '/media/*',
  '/.well-known/*',
  '/assets/*',
  '/icons/*',
  '/fonts/*',
  '/emoji/*',
];
for (const path of NOTHING)
  app.all(path, () => errorResponse(new Refused('gone', 'There is nothing at this address'), path));

// Every other address is a page of the web app, which is one file.
app.get('*', async (c) => {
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url), c.req.raw);
  const answer = new Response(page.body, page);
  for (const [name, value] of Object.entries(pageHeaders(c.req.raw))) answer.headers.set(name, value);
  return answer;
});

app.onError((error) => errorResponse(error, 'app'));

export default {
  fetch: app.fetch,
  scheduled: ({ scheduledTime }, env) => doChores(env, scheduledTime),
} satisfies ExportedHandler<Env>;
