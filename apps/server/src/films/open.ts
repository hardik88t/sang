import { driveAddress, Problem, pageOf, thumbOf } from '@sang/library';
import type { PlayableFilm, Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { gone, refuse } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { googleOf, lookUp, tell } from '../library/sites.ts';
import { saveVideos } from '../library/videos.ts';
import { findRoom } from '../rooms/repo.ts';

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
  /** They may see it by themselves, not only in a room. */
  open: number;
}

/** A film as one person sees it: under their own name for it, from where they left it. */
export async function readFilm(db: Db, me: Pick<Viewer, 'id' | 'role'>, key: string): Promise<FilmRow | null> {
  const [row] = await db.all<FilmRow>(sql`SELECT v.id AS key, v.kind, v.ref, COALESCE(i.title, v.title) AS title,
      v.info, v.fails, g.position AS at, g.watched, ${openVideo(me)} AS open
    FROM videos v LEFT JOIN items i ON i.owner_id = ${me.id} AND i.video_id = v.id
    LEFT JOIN progress g ON g.user_id = ${me.id} AND g.video_id = v.id WHERE v.id = ${key}`);
  return row ?? null;
}

/** The film, for someone who may see it: it's shared with them, or it's on or next in a room they're in now. */
export async function filmFor(env: Env, db: Db, me: Viewer, key: string, room?: string): Promise<FilmRow> {
  const film = await readFilm(db, me, key);
  if (film?.open) return film;
  if (film && room) {
    const { room: found } = await findRoom(db, me, room);
    if (await env.ROOMS.get(env.ROOMS.idFromName(found.id)).holds(me.username, key)) return film;
  }
  return gone('video');
}

/** Asks its site again, after a player couldn't open it, and counts it when the film is what's wrong. */
export async function lookAgain(env: Env, db: Db, film: FilmRow, request: Request): Promise<FilmRow> {
  if (film.kind === 'zip') return film;
  try {
    const found = await lookUp(film.kind, film.ref, googleOf(env, request));
    await db.run(saveVideos([found], Date.now()));
    return { ...film, info: JSON.stringify({ ...(JSON.parse(film.info) as VideoInfo), ...found.info }), fails: 0 };
  } catch (error) {
    if (error instanceof Problem && error.kind === 'gone') {
      const now = Date.now();
      await db.run(sql`UPDATE videos SET fails = fails + 1, failed_at = ${now}
        WHERE id = ${film.key} AND failed_at < ${now - ONE_FAILURE_MS}`);
    }
    return tell(error);
  }
}

const PLAYS_AS_IS = /\.(mp4|m4v|webm)$/i;
const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
};

/** Where its bytes are. Google sends a Drive film itself, with a key that only works on Sang's pages. */
export function addressOf(env: Env, { kind, ref }: FilmRow): { url: string; expires: number | null } {
  if (kind === 'drive') {
    if (!env.DRIVE_KEY) refuse('off', 'Drive links aren’t set up on this Sang (it needs a Drive API key).');
    return { url: driveAddress(ref, env.DRIVE_KEY ?? ''), expires: null };
  }
  return { url: pageOf(kind, ref) ?? refuse('off', 'Films in a zip can’t be played on this Sang yet'), expires: null };
}

/** Changes when the file does. A stream and a YouTube video have nothing to go by. */
export const versionOf = ({ info }: Pick<FilmRow, 'info'>): string => (JSON.parse(info) as VideoInfo).version ?? '1';

export function playable(env: Env, film: FilmRow): PlayableFilm {
  const info = JSON.parse(film.info) as VideoInfo;
  const { url, expires } = addressOf(env, film);
  const isStream = info.format === 'hls';
  const mime = isStream ? 'application/vnd.apple.mpegurl' : (info.type ?? MIME[info.format ?? ''] ?? null);
  const plays = info.format
    ? info.format === 'mp4' || info.format === 'webm'
    : PLAYS_AS_IS.test(info.file ?? '') || mime === 'video/mp4' || mime === 'video/webm';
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
    ready: plays || isStream || film.kind === 'youtube' ? 'as-is' : 'check',
    poster: thumbOf(film.kind, film.ref),
    captions: [],
    audio: [],
    chapters: [],
    at: film.watched ? 0 : (film.at ?? 0),
  };
}
