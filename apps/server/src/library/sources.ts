import { randomId } from '@sang/kit';
import { driveFolder, type Google, Problem, type SourceKind, youTubePlaylist, zipFilms } from '@sang/library';
import type { PartialWhy } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import type * as z from 'zod/mini';
import { batch, change, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { each } from './rows.ts';
import type { FoundVideo } from './sites.ts';
import { saveVideos } from './videos.ts';

/** A list older than this is asked for again when someone looks at it. */
const STALE_MS = 30 * 60_000;

interface Listing {
  name: string;
  size: number;
  partial: z.infer<typeof PartialWhy> | null;
  videos: (FoundVideo & { path: string; entry?: object })[];
}

/** Asks the site what's in it. */
async function listIt(kind: SourceKind, ref: string, google: Google): Promise<Listing> {
  if (kind === 'drive_folder') {
    const { name, films, more } = await driveFolder(ref, google);
    const videos = films.map(({ id, title, size, version, file, type, seconds, path }) => ({
      kind: 'drive' as const,
      ref: id,
      title,
      path,
      info: { size, version, file, type, ...(seconds ? { duration: seconds } : {}) },
    }));
    return { name, size: films.reduce((sum, film) => sum + film.size, 0), partial: more ? 'long' : null, videos };
  }
  if (kind === 'zip') {
    const { name, films, size } = await zipFilms(ref, google.fetch);
    const zip = await shortHash(ref);
    const videos = films.map(({ title, path, version, entry }) => ({
      kind: 'zip' as const,
      ref: `${zip}/${entry.n}`,
      title,
      path,
      entry,
      info: { size: entry.size, version, file: path.split('/').at(-1) ?? path },
    }));
    return { name, size, partial: null, videos };
  }
  const { name, films, partial } = await youTubePlaylist(ref, google);
  const videos = films.map(({ id, title }) => ({ kind: 'youtube' as const, ref: id, title, path: '', info: {} }));
  return { name, size: 0, partial, videos };
}

/** Names a zip in its films' refs without giving its link away. */
async function shortHash(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

const sourceId = (kind: SourceKind, ref: string): SQL =>
  sql`(SELECT id FROM sources WHERE kind = ${kind} AND ref = ${ref})`;

/** Writes down what's in it: only the rows that differ from last time. */
async function store(
  db: Db,
  kind: SourceKind,
  ref: string,
  listing: Listing,
): Promise<{ id: string; changed: boolean }> {
  const now = Date.now();
  const id = sourceId(kind, ref);
  const { name, size, partial, videos } = listing;
  const places = each(
    videos.map((video) => ({ kind: video.kind, ref: video.ref, path: video.path, entry: video.entry })),
  );
  const found = sql`${places} k JOIN videos v ON v.kind = k.value ->> 'kind' AND v.ref = k.value ->> 'ref'`;
  // The newest 15 of a YouTube playlist never take the place of all of them.
  const isLess = partial !== null && partial !== 'long';
  const whole = sql`EXISTS (SELECT 1 FROM sources s WHERE s.id = ${id} AND s.listed_at < ${now} AND ${isLess} AND s.partial IS NULL)`;
  const [, , , gone, put, rows] = await batch(db, [
    change(saveVideos(videos, now)),
    change(sql`INSERT INTO sources (id, kind, ref, name, size, partial, listed_at, checked_at)
      VALUES (${randomId(16)}, ${kind}, ${ref}, ${name}, ${size}, ${partial}, 0, ${now})
      ON CONFLICT (kind, ref) DO UPDATE SET checked_at = excluded.checked_at, problem = NULL`),
    change(sql`UPDATE sources SET name = ${name}, size = ${size}, partial = ${partial}, listed_at = ${now}
      WHERE id = ${id} AND NOT (${whole})`),
    change(sql`DELETE FROM source_videos WHERE source_id = ${id} AND NOT (${whole})
      AND video_id NOT IN (SELECT v.id FROM ${found})`),
    change(sql`INSERT INTO source_videos (source_id, video_id, position, path, entry)
      SELECT ${id}, v.id, k.key, k.value ->> 'path', k.value -> 'entry' FROM ${found} WHERE NOT (${whole})
      ON CONFLICT (source_id, video_id) DO UPDATE SET position = excluded.position, path = excluded.path, entry = excluded.entry
      WHERE position <> excluded.position OR path <> excluded.path OR entry IS NOT excluded.entry`),
    read<{ id: string }>(sql`SELECT id FROM sources WHERE kind = ${kind} AND ref = ${ref}`),
  ]);
  return { id: rows[0]?.id ?? '', changed: gone + put > 0 };
}

/** Someone new wants it: always asked of the site itself, so a folder that's no longer shared can't be had here. */
export async function openSource(db: Db, kind: SourceKind, ref: string, google: Google) {
  const listing = await listIt(kind, ref, google);
  return { ...(await store(db, kind, ref, listing)), name: listing.name };
}

export interface FollowedSource {
  id: string;
  kind: SourceKind;
  ref: string;
}

/**
 * Asks again. When the site doesn't answer, the list stays as it was, with what the site said: those who
 * follow it keep what they had. Says who has to look again.
 */
export async function refreshSource(db: Db, source: FollowedSource, google: Google): Promise<Problem | null> {
  try {
    await store(db, source.kind, source.ref, await listIt(source.kind, source.ref, google));
    return null;
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    await db.run(
      sql`UPDATE sources SET checked_at = ${Date.now()}, problem = ${error.message} WHERE id = ${source.id}`,
    );
    return error;
  }
}

/** The same in the background for a list that's getting old. One of many visitors does it. */
export async function freshen(db: Db, source: FollowedSource, google: Google): Promise<boolean> {
  const now = Date.now();
  const { meta } = await db.run(
    sql`UPDATE sources SET checked_at = ${now} WHERE id = ${source.id} AND checked_at < ${now - STALE_MS}`,
  );
  if (!meta.changes) return false;
  return (await refreshSource(db, source, google)) === null;
}
export const isStale = (checkedAt: number | null) => checkedAt !== null && checkedAt < Date.now() - STALE_MS;
