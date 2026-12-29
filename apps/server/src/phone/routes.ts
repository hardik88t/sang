import type { Env } from '../core/env.ts';
import { errorResponse, Refused } from '../core/errors.ts';
import type { App } from '../core/implement.ts';

// The Android app isn't in a store: it comes from here, and so do its updates.
// scripts/release-app.ts fills the bucket; nobody signs in for it, a phone without the app has no session yet.
const NEWEST = 'latest.json';
const APK = 'application/vnd.android.package-archive';

export function phoneRoutes(app: App) {
  app.get('/app/latest.json', (c) => give(c.env, NEWEST, { 'content-type': 'application/json' }));
  // Android asks for this when the app is installed, and then opens room links in the app.
  app.get('/.well-known/assetlinks.json', (c) =>
    give(c.env, 'assetlinks.json', { 'content-type': 'application/json' }),
  );

  // The link for people: always the newest.
  app.get('/app/sang.apk', async (c) => {
    const newest = await c.env.APP?.get(NEWEST);
    if (!newest) return nothing();
    const { url } = await newest.json<{ url: string }>();
    return give(c.env, url.replace('/app/', ''), {
      'content-type': APK,
      'content-disposition': 'attachment; filename="Sang.apk"',
    });
  });
  // The link for the app itself, which must get exactly the version it read about.
  app.get('/app/:file{[0-9]+\\.apk}', (c) =>
    give(c.env, c.req.param('file'), {
      'content-type': APK,
      'cache-control': 'public, max-age=31536000, immutable',
    }),
  );
}

const nothing = () => errorResponse(new Refused('gone', 'There is no Android app here yet'), '/app');

async function give(env: Env, key: string, headers: Record<string, string>): Promise<Response> {
  const file = await env.APP?.get(key);
  if (!file) return nothing();
  return new Response(file.body, {
    headers: {
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      ...headers,
      'content-length': String(file.size),
      etag: file.httpEtag,
    },
  });
}
