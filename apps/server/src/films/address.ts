import { siteOf } from '@sang/film-jobs';
import { DRIVE_API, driveAddress, languageIn, pageOf } from '@sang/library';
import { sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import { readSigned, sign } from '../core/sign.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { captionsOf, type Extra, sendExtra } from '../kept/extras.ts';
import { keptFile, readKept, sendKept, sendObjects } from '../kept/files.ts';
import { googleOf } from '../library/sites.ts';
import { type SoundRow, soundFile, soundsFor } from '../library/sounds.ts';
import { roleNow } from '../rooms/repo.ts';
import { mimeOf, versionOf } from './mime.ts';
import type { By, OpenFilm } from './open.ts';
import { type Passing, passOn } from './passing.ts';
import { fromZip, zipRow } from './zipped.ts';

/** What signed addresses are for, and how long they last. Longer than a film, shorter than a day. */
const MEDIA = 'media';
const ADDRESS_SECONDS = 6 * 3600;

/** Nobody asks for another address of a sound track while it plays, so this one is for the whole day. */
const SOUND_SECONDS = 24 * 3600;

/** An address works without a cookie, so it says itself whose it is, and ends with what let them see the film. */
interface MediaToken {
  key: string;
  version: string;
  /** Signed out, on that device or everywhere: it's over. */
  session: string;
  /** Who may see the film by themselves: the person it's for, or whoever brought it to a room they may be in. */
  by: By;
  /** Not the film itself, but this of what came with it. */
  extra?: Extra;
  /** Not the film either, but this sound track that somebody brought to it. */
  sound?: string;
}

/** Who asks, and from where. */
export interface Asker {
  session: string | null;
  request: Request;
  /** It's for a TV, which is no page of Sang. */
  tv?: boolean | undefined;
}

/**
 * Where a film's bytes are. One that Sang keeps comes from its own storage, whatever became of its link. Else Google
 * sends a Drive film itself, with a key that only works on Sang's pages: to a TV it comes through Sang, as a film in
 * a zip always does.
 */
export async function addressOf(
  env: Env,
  film: OpenFilm,
  { session, request, tv }: Asker,
): Promise<{ url: string; expires: number | null }> {
  const { kind, ref, kept } = film;
  if (!kept && kind === 'drive') {
    if (!env.DRIVE_KEY) refuse('off', 'Drive links aren’t set up on this Sang (it needs a Drive API key).');
    if (!tv) return { url: driveAddress(ref, env.DRIVE_KEY ?? ''), expires: null };
  } else if (!kept && kind === 'sang') refuse('gone', 'This was a copy that only Sang had, and it’s deleted');
  else if (!kept && kind !== 'zip') return { url: pageOf(kind, ref) ?? '', expires: null };
  return { url: await signed(env, film, { session, request }), expires: Date.now() + ADDRESS_SECONDS * 1000 };
}

async function signed(
  env: Env,
  film: OpenFilm,
  { session, request }: Asker,
  part: Pick<MediaToken, 'extra' | 'sound'> = {},
): Promise<string> {
  const { key, by } = film;
  const says: MediaToken = { key, version: versionOf(film), session: session ?? '', by, ...part };
  const { origin } = new URL(request.url);
  if (part.sound === undefined && part.extra === undefined)
    return `${origin}/media/${await sign(env, MEDIA, says, ADDRESS_SECONDS)}`;
  // What a device keeps with a film has a name that stays, so it's not fetched again for being signed again.
  const name = part.sound ?? `${key}-${says.version}-${part.extra}`;
  const token = await sign(env, MEDIA, says, part.sound ? SOUND_SECONDS : ADDRESS_SECONDS);
  return `${origin}/media/${encodeURIComponent(name)}?t=${token}`;
}

/** The sound tracks people brought to a film: what `me` may hear, and what each of these brought of their own. */
export async function soundsOf(
  env: Env,
  db: Db,
  film: OpenFilm,
  { me, broughtBy }: { me: OpenFilm['by'] | null; broughtBy: readonly OpenFilm['by'][] },
  asker: Asker,
) {
  const who = [...(me ? [me] : []), ...broughtBy];
  const found = new Map<string, Omit<SoundRow, 'by'> & Pick<OpenFilm, 'by'>>();
  for (const [i, rows] of (
    await batch(
      db,
      who.map((by) => soundsFor(by, film.key, by !== me)),
    )
  ).entries())
    for (const row of rows) {
      const by = who[i];
      if (by && !found.has(row.id)) found.set(row.id, { ...row, by });
    }
  return Promise.all(
    [...found.values()].map(async ({ id, label, by }) => ({
      id,
      label,
      language: languageIn(label),
      url: await signed(env, { ...film, by }, asker, { sound: id }),
    })),
  );
}

/** What came with a film that Sang keeps, at addresses like the film's own. */
export async function extrasOf(env: Env, film: OpenFilm, asker: Asker) {
  const kept = readKept(film.kept);
  if (!kept) return { poster: null, captions: [], chapters: [] };
  const address = (extra: Extra) => signed(env, film, asker, { extra });
  return {
    poster: kept.poster && (await address('poster')),
    captions: await captionsOf(kept, address),
    chapters: kept.chapters ?? [],
  };
}

/** Never says which of the reasons it was. */
const ended = () =>
  new Response('This address has ended. Open the film again', {
    status: 410,
    headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
  });

/** Answers a signed address, as long as what it was signed for still holds. */
export async function sendMedia(
  env: Env,
  db: Db,
  token: string,
  request: Request,
  later: (work: Promise<unknown>) => void,
): Promise<Response> {
  const says = await readSigned<MediaToken>(env, MEDIA, token);
  if (!says) return ended();
  const { key, version, session, by, extra, sound } = says;
  const asked = batch(db, [
    read<{
      holds: number;
      kind: string;
      ref: string;
      info: string;
      kept: string | null;
    }>(sql`SELECT v.kind, v.ref, v.info, ${keptFile} AS kept,
        EXISTS (SELECT 1 FROM sessions WHERE id = ${session} AND expires_at > ${Date.now()})
        AND EXISTS (SELECT 1 FROM users WHERE id = ${by.id} AND role = ${by.role}) AND ${openVideo(by)} AS holds
      FROM videos v LEFT JOIN kept c ON c.id = v.kept_id WHERE v.id = ${key}`),
    zipRow(key),
    soundFile(by, key, sound ?? ''),
  ]);
  const mayEnter = by.there ? roleNow(db, by.there.me, by.there.room) : true;
  const [[[film], [zip], own], entry] = await Promise.all([asked, mayEnter]);
  // Blocked, or the room was closed to them: what they had from there ends with it.
  if (!film?.holds || !entry) return ended();
  // It's the same whatever becomes of the film's own file.
  if (sound) return own && env.FILMS ? sendObjects(env.FILMS, own, request, later) : ended();
  if (versionOf(film) !== version) return ended();
  const kept = readKept(film.kept);
  if (extra !== undefined) return (kept && env.FILMS && (await sendExtra(env.FILMS, kept, extra))) || ended();
  if (kept && env.FILMS) return sendKept(env.FILMS, db, kept, request, later);
  if (film.kind === 'drive') return passOn(fromDrive(env, film, request), request);
  return zip ? passOn(fromZip(db, key, zip, later), request) : ended();
}

function fromDrive(env: Env, { ref, info }: { ref: string; info: string }, request: Request): Passing {
  const { fetch, key, referer } = googleOf(env, request);
  const about = JSON.parse(info) as VideoInfo;
  const site = siteOf({ kind: 'drive', id: ref }, { fetch, drive: { api: DRIVE_API, key: key ?? '', referer } });
  return {
    size: about.size ?? 0,
    type: mimeOf(about) ?? 'video/mp4',
    tag: versionOf({ info }),
    bytes: async (from, to, signal) => (await site.ask(from, to, signal)).body,
  };
}
