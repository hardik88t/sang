// Watching solo: no room, so the page asks here what to load for a film or a
// pasted link. The same links play as in a room, for any signed-in account,
// and what's played goes in that account's own Library, as it does from a room.
import { parseDrive, parseYouTube, parseMediaLink, linkOfKey, lookUpDrive, lookUpYouTube, driveMedia, youTubeMedia, DriveError, YouTubeError } from '../../sources.js';
import { checkLink, unseenLink } from './room.js';
import { keepWatched, nameOf, noteLink } from './libraries.js';
import { audioTracksForVideo } from './audio.js';
import { copiesOn, copyFor, holdLink, playable, withCopy } from './copies.js';
import { entryLink, ZipError } from './zips.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

//   POST /api/play   { movie } or { link, title? }  ->  { movie, media, pos, copies }
//                    { …, seen: true }: Sang was refused, but this person's browser
//                    got in (an error with `maybe` asks the page to try)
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
    const found = await open(env, user.id, link.slice(0, 2000), typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '', { hold: body.check !== true, seen: body.seen === true });
    if (body.check === true) return json(200, { ok: true });     // it opens, so the fault is elsewhere
    await keepWatched(env, user.id, found.keep).catch((err) => console.error(err));     // it plays either way
    if (!found.unopened) await noteLink(env, found.keep, true);
    // By the name they gave it, when it's in their Library.
    const called = await nameOf(env, user.id, found.keep).catch(() => null);
    if (called) found.media = { ...found.media, title: called };
    // Attached audio tracks (works for YouTube too).
    const audioTracks = await audioTracksForVideo(env, user, found.keep).catch(() => []);
    if (audioTracks.length) {
      const existing = Array.isArray(found.media.audioTracks) ? found.media.audioTracks : [];
      found.media = { ...found.media, audioTracks: [...existing, ...audioTracks.map(({ label, src }) => ({ label, src }))] };
    }
    return json(200, {
      movie: found.movie, media: withCopy(found.media, found.copy), pos: found.pos || 0, copies: copiesOn(env),
      ...(found.hold ? { hold: found.hold } : {}),      // sent back when the player can't play it (/api/copies)
    });
  } catch (err) {
    const known = err instanceof DriveError || err instanceof YouTubeError || err instanceof ZipError;
    if (!known) console.error(err);
    if (err.gone) await noteLink(env, parseMediaLink(link), false);
    return json(known ? 400 : 502, { error: known ? err.message : 'Something went wrong opening that link.', ...(err.maybe ? { maybe: true } : {}) });
  }
}

async function open(env, userId, text, title, { hold: wanted, seen }) {
  const site = env.SANG_PUBLIC_URL || 'https://localhost';
  const gd = parseDrive(text);
  if (gd) {
    if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive links aren’t set up on this Sang (it needs a Drive API key).');
    const copy = await copyOf(env, 'drive_file', gd.id);
    const file = await lookUpDrive(gd.id, env.SANG_DRIVE_KEY, `${site}/`, env.SANG_DRIVE_API || undefined)
      .catch((err) => { if (playable(copy)) return { name: `${copy.title}.mp4`, size: copy.size }; throw err; });
    const media = driveMedia(gd.id, file, env.SANG_DRIVE_KEY);
    return {
      copy,
      movie: `drive:${gd.id}`,
      media,
      keep: { kind: 'drive_file', ref: gd.id, title: media.title, info: { size: file.size, version: file.version } },
    };
  }
  const yt = parseYouTube(text);
  if (yt) {
    const name = await lookUpYouTube(yt.id);
    return { movie: `yt:${yt.id}`, media: youTubeMedia(yt.id, name), pos: yt.start, keep: { kind: 'youtube', ref: yt.id, title: name } };
  }
  const found = parseMediaLink(text);
  if (found?.kind === 'zip') throw new DriveError('A zip is a playlist of its own: add it in your Library, then play a video from it.');
  if (found?.kind !== 'link') throw new DriveError('Paste a Google Drive, YouTube or video link.');
  // A video inside a zip: Sang reads it out of the zip as it plays.
  const inZip = await entryLink(env, userId, found.ref);
  if (inZip) {
    const name = title || inZip.title;
    return { copy: await copyOf(env, 'link', found.ref), movie: `url:${found.ref}`, media: { kind: 'direct', title: name, src: inZip.url, url: inZip.url, ...(inZip.prepare ? { prepare: true, size: inZip.size, version: inZip.version, type: inZip.type } : {}) }, keep: { kind: 'link', ref: found.ref, title: name } };
  }
  let http = false;
  try { http = new URL(site).protocol === 'http:'; } catch { /* https only */ }
  // A copy plays even when its link doesn't work any more.
  const copy = await copyOf(env, 'link', found.ref);
  let hold = null;
  const look = wanted && copiesOn(env) ? async () => { hold = await holdLink(env, found.ref); return hold; } : undefined;
  const l = playable(copy) ? { kind: unseenLink(found.ref, http).kind, title: copy.title, url: found.ref } : seen ? unseenLink(found.ref, http) : await checkLink(found.ref, http, look);
  const name = title || l.title;
  return {
    copy,
    unopened: playable(copy),
    hold: hold?.id,
    movie: `url:${found.ref}`,
    media: { kind: l.kind, title: name, src: l.url, url: l.url },
    keep: { kind: 'link', ref: found.ref, title: name },
  };
}

const copyOf = async (env, kind, ref) => {
  const row = await copyFor(env, kind, ref).catch(() => null);
  return row && row.state !== 'failed' ? row : null;
};
