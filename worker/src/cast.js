// Films for a TV (Google Cast). The TV fetches the film by itself and isn't
// signed in, so it gets a link of its own: for one film, for a day, and only
// as long as whoever asked for it may still play that film.
//
//   POST /api/cast { src }            what a player here loads  ->  { url, type }
//   GET  /api/cast/<token>/<name>     the film, in parts as the TV asks for them
//
// A copy and a film in a zip are read from Sang's storage. A Drive film passes
// through from Google and nothing of it is kept: the Drive key only answers
// Sang's own pages, and a TV's isn't one. A plain link needs none of this: the
// TV opens it itself.
import { DRIVE_API, DriveError, lookUpDrive } from '../../sources.js';
import { newToken, sha256 } from './auth.js';
import { serveCopy } from './copies.js';
import { serveZip } from './zips.js';

const DAY = 24 * 60 * 60_000;
const TOKEN = /^[0-9a-f]{64}$/;
const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const site = (env) => (env.SANG_PUBLIC_URL || 'https://localhost').replace(/\/$/, '');
const gone = () => new Response('That film isn’t there any more', { status: 404, headers: { 'Cache-Control': 'no-store' } });

function filmOf(src) {
  const drive = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([\w-]{20,100})\?/.exec(src);
  if (drive) return { kind: 'drive', ref: drive[1] };
  if (/^\/copies\/[a-f0-9]+\/[a-f0-9]+\/[\w-]+\.[a-z0-9]{2,4}(\?part=1)?$/.test(src)) return { kind: 'copy', ref: src.split('?')[0] };
  if (/^\/api\/zip\/[a-f0-9]{16}\/\d{1,5}\/[^/?#]+$/.test(src)) return { kind: 'zip', ref: src };
  return null;
}

async function driveFilm(env, id, req) {
  const range = req.headers.get('Range');
  const res = await fetch(`${env.SANG_DRIVE_API || DRIVE_API}/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(env.SANG_DRIVE_KEY || '')}`, {
    method: req.method, headers: { Referer: `${site(env)}/`, ...(range ? { Range: range } : {}) }, redirect: 'follow', signal: req.signal,
  });
  if (!res.ok && res.status !== 416) {
    res.body?.cancel().catch(() => {});
    return new Response('Google won’t send that film right now', { status: res.status === 404 ? 404 : 502, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  const type = res.headers.get('Content-Type') || '';
  headers.set('Content-Type', /^video\//.test(type) ? type : 'video/mp4');
  for (const h of ['Content-Length', 'Content-Range']) if (res.headers.get(h)) headers.set(h, res.headers.get(h));
  return new Response(res.body, { status: res.status, headers });
}

// The film as its own address answers it for this account, which checks each
// time that they may play it.
function film(env, ctx, req, user, { kind, ref }) {
  if (kind === 'drive') return driveFilm(env, ref, req);
  const url = new URL(ref, site(env));
  const parts = url.pathname.split('/');
  return kind === 'copy' ? serveCopy(env, ctx, req, user, parts.slice(2), url) : serveZip(env, req, user, parts.slice(3));
}

export async function castApi(env, ctx, req, user, [token]) {
  if (token) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'Not allowed' });
    const row = TOKEN.test(token) ? await env.DB.prepare(
      'SELECT c.kind, c.ref, u.id, u.username, u.role FROM cast_links c JOIN users u ON u.id = c.user_id WHERE c.token_hash = ? AND c.expires_at > ?',
    ).bind(await sha256(token), Date.now()).first() : null;
    if (!row) return gone();
    const res = await film(env, ctx, req, { id: row.id, username: row.username, role: row.role }, row);
    const out = new Response(res.body, res);
    out.headers.set('Access-Control-Allow-Origin', '*');       // the TV's player is on another site
    return out;
  }
  if (!user) return json(401, { error: 'Sign in first' });
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const body = await req.json().catch(() => null);
  const found = filmOf(typeof body?.src === 'string' ? body.src.slice(0, 2000) : '');
  if (!found) return json(400, { error: 'That video can’t play on a TV' });
  let type = 'video/mp4';
  if (found.kind === 'drive') {
    if (!env.SANG_DRIVE_KEY) return json(400, { error: 'Drive links aren’t set up on this Sang (it needs a Drive API key).' });
    try {
      type = (await lookUpDrive(found.ref, env.SANG_DRIVE_KEY, `${site(env)}/`, env.SANG_DRIVE_API || undefined)).type || type;
    } catch (err) {
      return err instanceof DriveError ? json(400, { error: err.message }) : json(502, { error: 'Couldn’t reach Google Drive' });
    }
  } else {
    const head = await film(env, ctx, new Request(site(env), { method: 'HEAD' }), user, found);
    if (!head.ok) return json(404, { error: 'That film isn’t there any more' });
    type = head.headers.get('Content-Type') || type;
  }
  const word = newToken();
  await env.DB.prepare('DELETE FROM cast_links WHERE expires_at <= ?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO cast_links (token_hash, user_id, kind, ref, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(word), user.id, found.kind, found.ref, Date.now() + DAY).run();
  return json(200, { url: `${site(env)}/api/cast/${word}/film`, type: /^video\//.test(type) ? type : 'video/mp4' });
}
