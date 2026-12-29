import { randomId } from '@sang/kit';
import {
  type Google,
  inTurns,
  isDriveId,
  isYouTubeId,
  nameOfLink,
  Problem,
  playableLink,
  type SourceKind,
  tidy,
} from '@sang/library';
import type { Visibility } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { batch, change } from '../core/batch.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { WATCHED } from '../films/progress.ts';
import { each } from './rows.ts';
import { lookUp } from './sites.ts';
import { openSource } from './sources.ts';
import { saveAndName } from './videos.ts';

/** What someone brings along from today's Sang. A key is `drive:<id>`, `yt:<id>` or `url:<link>`. */
export interface Things {
  videos: { key: string; title: string; level: Visibility; addedAt: number }[];
  playlists: {
    name: string;
    level: Visibility;
    /** It shows what's in a Drive folder or a YouTube playlist: its videos come from there. */
    follows?: { kind: Exclude<SourceKind, 'zip'>; ref: string };
    videos: string[];
    hidden: string[];
  }[];
  /** `at` 0: marked as watched by hand, never played. */
  progress: { key: string; position: number; duration: number | null; at: number }[];
}

const MOST_IN_ONE = 1000;
const MOST_NAMED = 20;

interface Ref {
  kind: 'drive' | 'youtube' | 'link';
  ref: string;
}
/** null for what can't be played here: something shared from a PC, or a film out of a zip. */
function refOf(key: string): Ref | null {
  const [, what, ref = ''] = /^(drive|yt|url):(.+)$/s.exec(key) ?? [];
  if (what === 'drive') return isDriveId(ref) ? { kind: 'drive', ref } : null;
  if (what === 'yt') return isYouTubeId(ref) ? { kind: 'youtube', ref } : null;
  try {
    return what === 'url' && ref.length <= 2000 ? { kind: 'link', ref: playableLink(ref) } : null;
  } catch {
    return null;
  }
}

const inParts = <T>(all: T[]): T[][] =>
  Array.from({ length: Math.ceil(all.length / MOST_IN_ONE) }, (_, i) =>
    all.slice(i * MOST_IN_ONE, (i + 1) * MOST_IN_ONE),
  );
/** The rows of a list with the videos they mean. */
const withVideos = (rows: object[]): SQL =>
  sql`${each(rows)} k JOIN videos v ON v.kind = k.value ->> 'kind' AND v.ref = k.value ->> 'ref'`;

/**
 * Puts it all in someone's Library. Doing it again changes nothing that is there: what they renamed, moved or
 * watched here since then stays. A folder that doesn't answer leaves its playlist out; `failed` says how many.
 */
export async function putThings(env: Env, userId: number, things: Things, google: Google): Promise<{ failed: number }> {
  const db = database(env);
  const now = Date.now();
  const titles = new Map(things.videos.map(({ key, title }) => [key, tidy(title, 120)]));
  const keys = new Set([
    ...titles.keys(),
    ...things.playlists.flatMap((list) => [...list.videos, ...list.hidden]),
    ...things.progress.map(({ key }) => key),
  ]);
  // What someone calls a video is only theirs. Everyone else who has it sees the site's own name.
  const known = [...keys].flatMap((key) => {
    const at = refOf(key);
    return at ? [{ ...at, id: randomId(16), title: nameFor(at) }] : [];
  });
  for (const part of inParts(known))
    await db.run(sql`INSERT INTO videos (id, kind, ref, title, created_at)
      SELECT value ->> 'id', value ->> 'kind', value ->> 'ref', value ->> 'title', ${now} FROM ${each(part)} WHERE true
      ON CONFLICT (kind, ref) DO NOTHING`);

  const items = things.videos.flatMap(({ key, level, addedAt }) => {
    const at = refOf(key);
    return at ? [{ ...at, id: randomId(16), share: randomId(20), title: titles.get(key), level, addedAt }] : [];
  });
  for (const part of inParts(items))
    await db.run(sql`INSERT INTO items (id, owner_id, video_id, title, visibility, share_key, added_at)
      SELECT k.value ->> 'id', ${userId}, v.id, NULLIF(k.value ->> 'title', ''),
        k.value ->> 'level', k.value ->> 'share', MIN(${now}, k.value ->> 'addedAt') FROM ${withVideos(part)} WHERE true
      ON CONFLICT (owner_id, video_id) DO NOTHING`);

  let failed = 0;
  const seen = new Map<string, number>();
  for (const [i, list] of things.playlists.entries()) {
    const nth = (seen.get(list.name) ?? 0) + 1;
    seen.set(list.name, nth);
    // The same playlist has the same id each time it's brought, whatever it's called here by then.
    const id = await idFrom(`${userId}\n${list.name}\n${nth}`);
    const done = await putPlaylist(db, userId, { ...list, id, createdAt: now - i }, google);
    if (!done) failed++;
  }

  const places = things.progress.flatMap(({ key, position, duration, at }) => {
    const ref = refOf(key);
    const watched = duration ? position / duration >= WATCHED : false;
    // A mark made by hand has no time, and its place says nothing.
    return ref ? [{ ...ref, position: at ? Math.floor(position) : 0, duration, watched, at: Math.min(at, now) }] : [];
  });
  for (const part of inParts(places))
    await db.run(sql`INSERT INTO progress (user_id, video_id, position, duration, watched, played_at, updated_at)
      SELECT ${userId}, v.id, k.value ->> 'position', k.value ->> 'duration', k.value ->> 'watched',
        NULLIF(k.value ->> 'at', 0), k.value ->> 'at' FROM ${withVideos(part)} WHERE true
      ON CONFLICT (user_id, video_id) DO UPDATE SET position = excluded.position, duration = excluded.duration,
        watched = excluded.watched, played_at = excluded.played_at, updated_at = excluded.updated_at
      WHERE excluded.updated_at > progress.updated_at`);
  const unnamed = things.progress
    .filter(({ key, at }) => at && !titles.get(key))
    .toSorted((a, b) => b.at - a.at)
    .slice(0, MOST_NAMED);
  await nameThem(
    db,
    unnamed.flatMap(({ key }) => refOf(key) ?? []),
    google,
  );
  return { failed };
}

/** The names of what they watched and never kept, so that their history doesn't say "Drive video" twenty times. */
async function nameThem(db: Db, refs: Ref[], google: Google) {
  const some = refs.filter(({ kind }) => kind !== 'link');
  if (!some.length) return;
  const known = await db.all<Ref>(
    sql`SELECT v.kind, v.ref FROM ${withVideos(some)} WHERE v.info ->> 'askedAt' IS NULL`,
  );
  const found = await inTurns(known, 6, async ({ kind, ref }) => {
    try {
      return [await lookUp(kind, ref, google)];
    } catch (error) {
      if (error instanceof Problem) return []; // it's asked again when it's played
      throw error;
    }
  });
  await saveAndName(db, found.flat());
}

type Brought = Things['playlists'][number] & { id: string; createdAt: number };

async function putPlaylist(db: Db, userId: number, list: Brought, google: Google): Promise<boolean> {
  let sourceId: string | null = null;
  if (list.follows) {
    try {
      sourceId = (await openSource(db, list.follows.kind, list.follows.ref, google)).id;
    } catch (error) {
      if (error instanceof Problem) return false;
      throw error;
    }
  }
  const refs = (keys: string[]) => keys.flatMap((key) => refOf(key) ?? []);
  const name = tidy(list.name, 40) || 'Playlist';
  const mine = sql`EXISTS (SELECT 1 FROM playlists WHERE id = ${list.id} AND owner_id = ${userId})`;
  await batch(db, [
    change(sql`INSERT INTO playlists (id, owner_id, name, source_id, visibility, share_key, created_at)
      VALUES (${list.id}, ${userId}, ${name}, ${sourceId}, ${list.level}, ${randomId(20)}, ${list.createdAt})
      ON CONFLICT DO NOTHING`),
    change(sql`INSERT INTO playlist_videos (playlist_id, video_id, position, added_at)
      SELECT ${list.id}, v.id, 1024 * (k.key + 1), ${list.createdAt} FROM ${withVideos(sourceId ? [] : refs(list.videos))}
      WHERE ${mine} ON CONFLICT DO NOTHING`),
    change(sql`INSERT INTO playlist_hidden (playlist_id, video_id)
      SELECT ${list.id}, v.id FROM ${withVideos(refs(list.hidden))} WHERE ${mine} ON CONFLICT DO NOTHING`),
    // A video in a playlist is seen by whoever sees the playlist, and by nobody else.
    change(sql`UPDATE items SET visibility = 'private' WHERE owner_id = ${userId} AND visibility <> 'private'
      AND video_id IN (SELECT video_id FROM playlist_videos WHERE playlist_id = ${list.id})`),
  ]);
  return true;
}

const nameFor = ({ kind, ref }: Ref) =>
  kind === 'link' ? nameOfLink(ref) : kind === 'drive' ? 'Drive video' : 'YouTube video';

async function idFrom(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** What an account leaves behind that doesn't go with its rows: lists that nobody follows any more. */
export async function cleanUp(env: Env): Promise<void> {
  await database(env).run(
    sql`DELETE FROM sources WHERE NOT EXISTS (SELECT 1 FROM playlists p WHERE p.source_id = sources.id)`,
  );
}
