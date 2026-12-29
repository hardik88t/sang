import { Fail, replyFor, siteOf, startOf, type ZipFilm } from '@sang/film-jobs';
import { Problem, problemOf } from '@sang/library';
import { sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { refuse } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { tell } from '../library/sites.ts';
import { mimeOf } from './mime.ts';

export interface Zipped {
  sourceId: string;
  /** The zip's own link. It never leaves the server. */
  link: string;
  film: ZipFilm & { start?: number };
  info: VideoInfo;
}

/** Where a film from a zip is. */
export async function zipOf(db: Db, key: string): Promise<Zipped | null> {
  const [row] = await db.all<{ sourceId: string; link: string; entry: string; info: string }>(sql`
    SELECT s.id AS sourceId, s.ref AS link, sv.entry, v.info FROM source_videos sv JOIN sources s ON s.id = sv.source_id
    JOIN videos v ON v.id = sv.video_id WHERE sv.video_id = ${key} AND s.kind = 'zip' LIMIT 1`);
  return row
    ? { ...row, film: JSON.parse(row.entry) as Zipped['film'], info: JSON.parse(row.info) as VideoInfo }
    : null;
}

const HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'content-range, content-length, etag, accept-ranges',
  'referrer-policy': 'no-referrer',
};

/**
 * A film straight out of its zip, or the part of it that was asked for. Its bytes pass through without being
 * looked at. One that is squeezed can only be read from its start, so then there is no jumping in it.
 */
export async function sendZipped(
  db: Db,
  { key, version }: { key: string; version: string },
  request: Request,
  later: (work: Promise<unknown>) => void,
): Promise<Response> {
  const zip = await zipOf(db, key);
  if (!zip) return refuse('gone', 'That film isn’t there any more');
  if (zip.info.version !== version) return refuse('gone', 'This film’s file has changed. Open it again');
  const { link, film } = zip;
  const type = mimeOf(zip.info) ?? 'application/octet-stream';
  const options = { fetch: (url: string, init?: RequestInit) => fetch(url, init) };
  const headers = (name: string) => request.headers.get(name);
  const reply = replyFor(
    {
      method: request.method,
      range: film.squeezed ? null : headers('range'),
      ifRange: headers('if-range'),
      ifNoneMatch: headers('if-none-match'),
    },
    { size: film.size, type, tag: version },
  );
  const answer = (body: ReadableStream<Uint8Array> | null) =>
    new Response(body, {
      status: reply.status,
      headers: { ...reply.headers, ...HEADERS, ...(film.squeezed ? { 'Accept-Ranges': 'none' } : {}) },
    });
  if (request.method === 'HEAD' || reply.status === 304 || reply.status === 416) return answer(null);

  try {
    const start = film.start ?? (await startOf(siteOf({ kind: 'link', url: link }, options), film, request.signal));
    if (film.start === undefined)
      later(
        db.run(sql`UPDATE source_videos SET entry = json_set(entry, '$.start', ${start})
          WHERE source_id = ${zip.sourceId} AND video_id = ${key}`),
      );
    const site = siteOf({ kind: 'entry', url: link, film, start }, options);
    const { body } = film.squeezed
      ? await site.ask(0, null, request.signal)
      : await site.ask(reply.from, reply.to, request.signal);
    return answer(film.squeezed ? body.pipeThrough(new DecompressionStream('deflate-raw')) : body);
  } catch (error) {
    const problem = problemOf(error);
    if (problem instanceof Problem) return tell(problem);
    throw error instanceof Fail ? new Error(error.code) : error;
  }
}
