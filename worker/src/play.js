// Watching solo: no room, so the page asks here what to load for a film or a
// pasted link. The same links play as in a room, for any signed-in account,
// and what's played goes in that account's own Library, as it does from a room.
import { parseDrive, parseYouTube, parseMediaLink, linkOfKey, lookUpDrive, lookUpYouTube, driveMedia, youTubeMedia, DriveError, YouTubeError } from '../../sources.js';
import { checkLink } from './room.js';
import { keepWatched, noteLink } from './libraries.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

//   POST /api/play   { movie } or { link, title? }  ->  { movie, media, pos }
//                    { …, check: true }: a player gave up on it, so does the link
//                    still open? Nothing is kept or played.  ->  { ok: true }
export async function playApi(env, req, user) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }
  const link = typeof body?.link === 'string' ? body.link : linkOfKey(typeof body?.movie === 'string' ? body.movie : '');
  if (!link) return json(404, { error: 'That film isn’t there any more' });
  try {
    const found = await open(env, link.slice(0, 2000), typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '');
    if (body.check === true) return json(200, { ok: true });     // it opens, so the fault is elsewhere
    await keepWatched(env, user.id, found.keep).catch((err) => console.error(err));     // it plays either way
    await noteLink(env, found.keep, true);
    return json(200, { movie: found.movie, media: found.media, pos: found.pos || 0 });
  } catch (err) {
    const known = err instanceof DriveError || err instanceof YouTubeError;
    if (!known) console.error(err);
    if (err.gone) await noteLink(env, parseMediaLink(link), false);
    return json(known ? 400 : 502, { error: known ? err.message : 'Something went wrong opening that link.' });
  }
}

async function open(env, text, title) {
  const site = env.SANG_PUBLIC_URL || 'https://localhost';
  const gd = parseDrive(text);
  if (gd) {
    if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive links aren’t set up on this Sang (it needs a Drive API key).');
    const file = await lookUpDrive(gd.id, env.SANG_DRIVE_KEY, `${site}/`, env.SANG_DRIVE_API || undefined);
    const media = driveMedia(gd.id, file, env.SANG_DRIVE_KEY);
    return { movie: `drive:${gd.id}`, media, keep: { kind: 'drive_file', ref: gd.id, title: media.title, info: { size: file.size, version: file.version } } };
  }
  const yt = parseYouTube(text);
  if (yt) {
    const name = await lookUpYouTube(yt.id);
    return { movie: `yt:${yt.id}`, media: youTubeMedia(yt.id, name), pos: yt.start, keep: { kind: 'youtube', ref: yt.id, title: name } };
  }
  const found = parseMediaLink(text);
  if (found?.kind !== 'link') throw new DriveError('Paste a Google Drive, YouTube or video link.');
  let http = false;
  try { http = new URL(site).protocol === 'http:'; } catch { /* https only */ }
  const l = await checkLink(found.ref, http);
  const name = title || l.title;
  return { movie: `url:${found.ref}`, media: { kind: l.kind, title: name, src: l.url, url: l.url }, keep: { kind: 'link', ref: found.ref, title: name } };
}
