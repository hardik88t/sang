import type { Env } from '../core/env.ts';
import { errorResponse, Refused } from '../core/errors.ts';
import type { App } from '../core/implement.ts';
import { checkLimit } from '../limits/index.ts';
import { APK, NEWEST } from './files.ts';
import { announce, keepApp, onlyRelease, Release } from './release.ts';

// The Android app isn't in a store: it comes from here, and so do its updates.
// scripts/release-app.ts brings it; nobody signs in to fetch it, a phone without the app has no session yet.

export function phoneRoutes(app: App) {
  app.get('/app/latest.json', (c) => give(c.env, NEWEST, { 'content-type': 'application/json' }));
  // Android asks for this when the app is installed, and then opens room links in the app.
  app.get('/.well-known/assetlinks.json', (c) =>
    give(c.env, 'assetlinks.json', { 'content-type': 'application/json' }),
  );

  // The link for people: always the newest.
  app.get('/app/sang.apk', async (c) => {
    const newest = await (await c.env.APP.get(NEWEST))?.json<{ url: string }>();
    if (!newest) return nothing();
    return give(c.env, newest.url.replace('/app/', ''), {
      'content-type': APK,
      'content-disposition': 'attachment; filename="Sang.apk"',
    });
  });
  // The link for the app itself, which must get exactly the version it read about.
  app.get(FILE, (c) =>
    give(c.env, c.req.param('file'), {
      'content-type': APK,
      'cache-control': 'public, max-age=31536000, immutable',
    }),
  );

  app.put(FILE, async (c) => {
    await checkLimit(c.env, 'door', c.req.raw, null);
    await onlyRelease(c.req.raw, c.env);
    await keepApp(c.env, c.req.param('file'), c.req.raw);
    return c.body(null, 204);
  });
  app.put('/app/latest.json', async (c) => {
    await checkLimit(c.env, 'door', c.req.raw, null);
    await onlyRelease(c.req.raw, c.env);
    await announce(c.env, Release.parse(await c.req.json()));
    return c.body(null, 204);
  });
}
const FILE = '/app/:file{[0-9]+\\.apk}';

const nothing = () => errorResponse(new Refused('gone', 'There is no Android app here yet'), '/app');

async function give(env: Env, key: string, headers: Record<string, string>): Promise<Response> {
  const file = await env.APP.get(key);
  if (!file) return nothing();
  return new Response(file.body, {
    headers: {
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      // So that the phone can show how far it is.
      'content-length': String(file.size),
      ...headers,
    },
  });
}
