import { Problem, thumbOf, type VideoKind } from '@sang/library';
import type { PlayableFilm, Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, change, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { gone, Refused } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { keptFile, readKept } from '../kept/files.ts';
import { tellOf } from '../kept/tell.ts';
import { inList } from '../library/rows.ts';
import { googleOf, lookUp, tell } from '../library/sites.ts';
import { refreshSource } from '../library/sources.ts';
import { saveVideos } from '../library/videos.ts';
import { findRoom } from '../rooms/repo.ts';
import { type Asker, addressOf, extrasOf, soundsOf } from './address.ts';
import { mimeOf, playsAsIs, versionOf } from './mime.ts';
import { zipRow } from './zipped.ts';

/** A failure counts once in this time, however many devices report it. */
const ONE_FAILURE_MS = 30_000;

export interface FilmRow {
  key: string;
  kind: VideoKind;
  ref: string;
  title: string;
  /** For everybody else. */
  called: string;
  info: string;
  /** Sang's own copy, when it can be played: `readKept`. */
  kept: string | null;
  fails: number;
  at: number | null;
  watched: number | null;
  /** They took it out of their history. */
  forgotten: number | null;
  /** They may see it by themselves, not only in a room. */
  open: number;
  /** Somebody brought a sound track to it. */
  sounded: number;
}

/** A film as one person sees it: under their own name for it, from where they left it. */
export async function readFilm(db: Db, me: Pick<Viewer, 'id' | 'role'>, key: string): Promise<FilmRow | null> {
  const [row] =
    await db.all<FilmRow>(sql`SELECT v.id AS key, v.kind, v.ref, COALESCE(i.title, v.title) AS title, v.title AS called,
      v.info, ${keptFile} AS kept, v.fails, g.position AS at, g.watched, g.forgotten, ${openVideo(me)} AS open,
      EXISTS (SELECT 1 FROM items si JOIN sounds s ON s.item_id = si.id AND s.ready WHERE si.video_id = v.id) AS sounded
    FROM videos v LEFT JOIN kept c ON c.id = v.kept_id LEFT JOIN items i ON i.owner_id = ${me.id} AND i.video_id = v.id
    LEFT JOIN progress g ON g.user_id = ${me.id} AND g.video_id = v.id WHERE v.id = ${key}`);
  return row ?? null;
}

type Person = Pick<Viewer, 'id' | 'role'>;
/** Who lets somebody see a film: themselves, or whoever brought it to a room, as long as `me` may be in there. */
export type By = Person & { there?: { room: string; me: Person } };
export type OpenFilm = FilmRow & { by: By };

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
export async function filmFor(env: Env, db: Db, me: Viewer, key: string, room?: string): Promise<OpenFilm> {
  const film = await readFilm(db, me, key);
  if (film?.open) return { ...film, by: { id: me.id, role: me.role } };
  const by = film && room ? (await openInRoom(env, db, me, [key], room)).get(key) : undefined;
  return film && by ? { ...film, by } : gone('video');
}

/** Whoever put each of these on or next in this room, while `me` is in it. */
async function broughtInto(env: Env, db: Db, me: Viewer, keys: string[], room: string) {
  const { id } = (await findRoom(db, me, room)).room;
  const brought: string[][] = await env.ROOMS.get(env.ROOMS.idFromName(id)).broughtBy(me.username, keys);
  return { brought, there: { room: id, me: { id: me.id, role: me.role } } };
}

/**
 * Which of these are on or next in this room, where they are now, and may be opened by someone who brought them:
 * each with that person.
 */
export async function openInRoom(env: Env, db: Db, me: Viewer, keys: string[], room: string): Promise<Map<string, By>> {
  const { brought, there } = await broughtInto(env, db, me, keys, room);
  const open = new Map<string, By>();
  for (const account of new Set(brought.flat())) {
    const theirs = keys.filter((key, i) => !open.has(key) && brought[i]?.includes(account));
    const person = theirs.length ? await personOf(db, account) : null;
    if (!person) continue;
    const rows = await db.all<{ id: string }>(
      sql`SELECT v.id FROM videos v WHERE v.id IN ${inList(theirs)} AND ${openVideo(person)}`,
    );
    for (const { id } of rows) open.set(id, { ...person, there });
  }
  return open;
}

/**
 * What Sang knows of it so far, asked of its site when that's nothing yet: a video brought from somewhere else
 * comes with only its name. When the site doesn't answer the player may still try.
 */
export async function lookOnce(env: Env, db: Db, film: OpenFilm, request: Request): Promise<OpenFilm> {
  if (film.info !== '{}' || film.kind === 'youtube' || film.kept) return film;
  try {
    return await lookAgain(env, db, film, request);
  } catch (error) {
    if (error instanceof Refused && (error.code === 'unreachable' || film.kind === 'link')) return film;
    throw error;
  }
}

/**
 * Asks its site again, after a player couldn't open it, and counts it when the film is what's wrong. From then on the
 * half plays that Sang may have of it. A whole one that Sang keeps doesn't depend on its site any more.
 */
export async function lookAgain(env: Env, db: Db, film: OpenFilm, request: Request): Promise<OpenFilm> {
  if (film.kept || film.kind === 'sang') return film;
  const google = googleOf(env, request);
  try {
    if (film.kind === 'zip') {
      const [[zip]] = await batch(db, [zipRow(film.key)]);
      const problem = zip && (await refreshSource(db, { id: zip.sourceId, kind: 'zip', ref: zip.link }, google));
      if (problem) throw problem;
    } else await db.run(saveVideos([await lookUp(film.kind, film.ref, google)], Date.now()));
    const [now] = await db.all<{ info: string }>(sql`SELECT info FROM videos WHERE id = ${film.key}`);
    return { ...film, info: now?.info ?? film.info, fails: 0 };
  } catch (error) {
    if (error instanceof Problem && error.kind === 'gone') {
      const now = Date.now();
      const [, [half]] = await batch(db, [
        change(sql`UPDATE videos SET fails = fails + 1, failed_at = ${now}
          WHERE id = ${film.key} AND failed_at < ${now - ONE_FAILURE_MS}`),
        read<Pick<FilmRow, 'kept' | 'fails'>>(sql`SELECT ${keptFile} AS kept, v.fails FROM videos v
          JOIN kept c ON c.id = v.kept_id WHERE v.id = ${film.key}`),
      ]);
      if (half?.kept) {
        await tellOf(env, [film.key], []);
        return { ...film, ...half };
      }
    }
    return tell(error);
  }
}

/**
 * The sound tracks people brought to it: this person's and what friends share with them, and in a room those that
 * whoever put it on brought themselves.
 */
export async function soundsWith(env: Env, db: Db, me: Viewer, film: OpenFilm, asker: Asker, room?: string) {
  if (!film.sounded) return [];
  const broughtBy = new Map<number, By>();
  if (room) {
    // Not being in it any more is no reason not to hear one's own.
    const into = await broughtInto(env, db, me, [film.key], room).catch(() => null);
    for (const name of new Set(into?.brought.flat())) {
      const person = await personOf(db, name);
      if (into && person && person.id !== me.id) broughtBy.set(person.id, { ...person, there: into.there });
    }
  }
  return soundsOf(env, db, film, { me: film.open ? film.by : null, broughtBy: [...broughtBy.values()] }, asker);
}

export async function playable(
  env: Env,
  film: OpenFilm,
  asker: Asker,
  theirs: Pick<PlayableFilm, 'who' | 'audio'>,
): Promise<PlayableFilm> {
  const kept = readKept(film.kept);
  const known = JSON.parse(film.info) as VideoInfo;
  const info: VideoInfo = kept
    ? { type: kept.type, size: kept.file.size, ...(kept.seconds ? { duration: kept.seconds } : {}) }
    : known;
  const { url, expires } = await addressOf(env, film, asker);
  const { poster, captions, chapters } = await extrasOf(env, film, asker);
  const isStream = info.format === 'hls';
  const mime = isStream ? 'application/vnd.apple.mpegurl' : mimeOf(info);
  return {
    key: film.key,
    version: versionOf(film),
    title: film.title,
    called: film.called,
    length: info.duration ?? known.duration ?? null,
    kind: film.kind === 'youtube' ? 'youtube' : isStream ? 'hls' : 'file',
    url,
    youtube: film.kind === 'youtube' ? film.ref : null,
    expires,
    size: info.size || null,
    mime,
    ready: playsAsIs(info) || isStream || film.kind === 'youtube' ? 'as-is' : 'check',
    poster: thumbOf(film.kind, film.ref) ?? poster,
    captions,
    ...theirs,
    chapters,
    at: film.watched ? 0 : (film.at ?? 0),
  };
}
