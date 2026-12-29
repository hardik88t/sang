import { Hono } from 'hono';
import { adminRoutes } from './admin/routes.ts';
import { devRoutes } from './auth/dev.ts';
import { authRoutes } from './auth/routes.ts';
import type { Env } from './core/env.ts';
import { errorResponse, Refused } from './core/errors.ts';
import { FILE_HEADERS, pageHeaders } from './core/headers.ts';
import type { App } from './core/implement.ts';
import { filmRoutes } from './films/routes.ts';
import { playlistRoutes } from './library/playlist-routes.ts';
import { videoRoutes } from './library/video-routes.ts';
import { phoneRoutes } from './phone/routes.ts';
import { roomRoutes } from './rooms/routes.ts';
import { userRoutes } from './users/notify.ts';

export { RoomObject } from './rooms/RoomObject.ts';
export { UserChannel } from './users/UserChannel.ts';

const app: App = new Hono<{ Bindings: Env }>();

authRoutes(app);
devRoutes(app);
adminRoutes(app);
roomRoutes(app);
videoRoutes(app);
playlistRoutes(app);
filmRoutes(app);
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

for (const path of ['/api/*', '/ws/*', '/app/*', '/media/*', '/.well-known/*'])
  app.all(path, () => errorResponse(new Refused('gone', 'There is nothing at this address'), path));

// Everything else is the web app: its own files, or the page for any other address.
app.get('*', async (c) => {
  const file = await c.env.ASSETS.fetch(c.req.raw);
  const isPage = file.headers.get('content-type')?.startsWith('text/html');
  const answer = new Response(file.body, file);
  for (const [name, value] of Object.entries(isPage ? pageHeaders(c.req.raw) : FILE_HEADERS))
    answer.headers.set(name, value);
  return answer;
});

app.onError((error) => errorResponse(error, 'app'));

export default { fetch: app.fetch } satisfies ExportedHandler<Env>;
