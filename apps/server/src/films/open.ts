import { driveAddress, Problem, pageOf, thumbOf } from '@sang/library';
import type { PlayableFilm, Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { gone, Refused, refuse } from '../core/errors.ts';
import { sign } from '../core/sign.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { inList } from '../library/rows.ts';
import { googleOf, lookUp, tell } from '../library/sites.ts';
import { refreshSource } from '../library/sources.ts';
import { saveVideos } from '../library/videos.ts';
import { findRoom } from '../rooms/repo.ts';
import { mimeOf, playsAsIs } from './mime.ts';
import { zipOf } from './zipped.ts';

/** Signed addresses: what they're for, and how long they last. Longer than a film, shorter than a day. */
export const MEDIA = 'media';
const ADDRESS_SECONDS = 6 * 3600;
export interface MediaToken {
  key: string;
  version: string;
}

/** A failure counts once in this time, however many devices report it. */
const ONE_FAILURE_MS = 30_000;

export interface FilmRow {
  key: string;
  kind: 'drive' | 'youtube' | 'link' | 'zip';
  ref: string;
  title: string;
  info: string;
  fails: number;
  at: number | null;
  watched: number | null;
  /** They took it out of their history. */
  forgotten: number | null;
  /** They may see it by themselves, not only in a room. */
  open: number;
}

/** A film as one person sees it: under their own name for it, from where they left it. */
export async function readFilm(db: Db, me: Pick<Viewer, 'id' | 'role'>, key: string): Promise<FilmRow | null> {
  const [row] = await db.all<FilmRow>(sql`SELECT v.id AS key, v.kind, v.ref, COALESCE(i.title, v.title) AS title,
      v.info, v.fails, g.position AS at, g.watched, g.forgotten, ${openVideo(me)} AS open
    FROM videos v LEFT JOIN items i ON i.owner_id = ${me.id} AND i.video_id = v.id
    LEFT JOIN progress g ON g.user_id = ${me.id} AND g.video_id = v.id WHERE v.id = ${key}`);
  return row ?? null;
}

type Person = Pick<Viewer, 'id' | 'role'>;
const personOf = async (db: Db, username: string): Promise<Person | null> =>
  (await db.all<Person>(sql`SELECT id, role FROM users WHERE username = ${username}`))[0] ?? null;

/** The same for the account of this name, if they may see it by themselves. */
export async function filmOf(db: Db, username: string, key: string): Promise<FilmRow | null> {
  const person = await personOf(db, username);
  const film = person ? await readFilm(db, person, key) : null;
  return film?.open ? film : null;
}

/**
 * The film, for someone who may see it: it's shared with them, or it's on or next in a room they're in now, brought
 * there by someone who may see it. Without that last part, naming a film in a room of one's own would open it.
 */
export async function filmFor(env: Env, db: Db, me: Viewer, key: string, room?: string): Promise<FilmRow> {
  const film = await readFilm(db, me, key);
  if (film?.open) return film;
  if (film && room && (await openInRoom(env, db, me, [key], room)).length) return film;
  return gone('video');
}

/** Which of these are on or next in this room, where they are now, and may be opened by someone who brought them. */
export async function openInRoom(env: Env, db: Db, me: Viewer, keys: string[], room: string): Promise<string[]> {
  const { room: found } = await findRoom(db, me, room);
  const brought = await env.ROOMS.get(env.ROOMS.idFromName(found.id)).broughtBy(me.username, keys);
  const open = new Set<string>();
  for (const account of new Set(brought.flat())) {
    const theirs = keys.filter((key, i) => !open.has(key) && brought[i]?.includes(account));
    const person = theirs.length ? await personOf(db, account) : null;
    if (!person) continue;
    const rows = await db.all<{ id: string }>(
      sql`SELECT v.id FROM videos v WHERE v.id IN ${inList(theirs)} AND ${openVideo(person)}`,
    );
    for (const { id } of rows) open.add(id);
  }
  return [...open];
}

/**
 * What Sang knows of it so far, asked of its site when that's nothing yet: a video brought from somewhere else
 * comes with only its name. When the site doesn't answer the player may still try.
 */
export async function lookOnce(env: Env, db: Db, film: FilmRow, request: Request): Promise<FilmRow> {
  if (film.info !== '{}' || film.kind === 'youtube') return film;
  try {
    return await lookAgain(env, db, film, request);
  } catch (error) {
    if (error instanceof Refused && (error.code === 'unreachable' || film.kind === 'link')) return film;
    throw error;
  }
}

/** Asks its site again, after a player couldn't open it, and counts it when the film is what's wrong. */
export async function lookAgain(env: Env, db: Db, film: FilmRow, request: Request): Promise<FilmRow> {
  const google = googleOf(env, request);
  try {
    if (film.kind === 'zip') {
      const zip = await zipOf(db, film.key);
      const problem = zip && (await refreshSource(db, { id: zip.sourceId, kind: 'zip', ref: zip.link }, google));
      if (problem) throw problem;
    } else await db.run(saveVideos([await lookUp(film.kind, film.ref, google)], Date.now()));
    const [now] = await db.all<{ info: string }>(sql`SELECT info FROM videos WHERE id = ${film.key}`);
    return { ...film, info: now?.info ?? film.info, fails: 0 };
  } catch (error) {
    if (error instanceof Problem && error.kind === 'gone') {
      const now = Date.now();
      await db.run(sql`UPDATE videos SET fails = fails + 1, failed_at = ${now}
        WHERE id = ${film.key} AND failed_at < ${now - ONE_FAILURE_MS}`);
    }
    return tell(error);
  }
}

export interface Address {
  url: string;
  expires: number | null;
}

/**
 * Where its bytes are. Google sends a Drive film itself, with a key that only works on Sang's pages. A film in a
 * zip comes through Sang, at an address that says which film it's for and needs no cookie.
 */
export async function addressOf(env: Env, film: FilmRow, request: Request): Promise<Address> {
  const { kind, ref } = film;
  if (kind === 'drive') {
    if (!env.DRIVE_KEY) refuse('off', 'Drive links aren’t set up on this Sang (it needs a Drive API key).');
    return { url: driveAddress(ref, env.DRIVE_KEY ?? ''), expires: null };
  }
  if (kind !== 'zip') return { url: pageOf(kind, ref) ?? '', expires: null };
  const says: MediaToken = { key: film.key, version: versionOf(film) };
  const token = await sign(env, MEDIA, says, ADDRESS_SECONDS);
  return { url: `${new URL(request.url).origin}/media/${token}`, expires: Date.now() + ADDRESS_SECONDS * 1000 };
}

/** Changes when the file does. A stream and a YouTube video have nothing to go by. */
export const versionOf = ({ info }: Pick<FilmRow, 'info'>): string => (JSON.parse(info) as VideoInfo).version ?? '1';

export async function playable(env: Env, film: FilmRow, request: Request): Promise<PlayableFilm> {
  const info = JSON.parse(film.info) as VideoInfo;
  const { url, expires } = await addressOf(env, film, request);
  const isStream = info.format === 'hls';
  const mime = isStream ? 'application/vnd.apple.mpegurl' : mimeOf(info);
  return {
    key: film.key,
    version: versionOf(film),
    title: film.title,
    length: info.duration ?? null,
    kind: film.kind === 'youtube' ? 'youtube' : isStream ? 'hls' : 'file',
    url,
    youtube: film.kind === 'youtube' ? film.ref : null,
    expires,
    size: info.size || null,
    mime,
    ready: playsAsIs(info) || isStream || film.kind === 'youtube' ? 'as-is' : 'check',
    poster: thumbOf(film.kind, film.ref),
    captions: [],
    audio: [],
    chapters: [],
    at: film.watched ? 0 : (film.at ?? 0),
  };
}
