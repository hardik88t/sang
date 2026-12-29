import { type File, type FilmFacts, pour } from '@sang/film-jobs';
import { sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { answerWith, hasBody, replyTo } from '../films/reply.ts';

/** A kept film that can be played. */
export interface KeptFile extends Pick<FilmFacts, 'file' | 'poster'> {
  id: string;
  type: string;
  version: string;
  seconds: number | null;
  /** Its link stopped partway: it plays up to `seconds`. */
  part: number;
  captions: FilmFacts['captions'] | null;
  chapters: FilmFacts['chapters'] | null;
}

/**
 * It as JSON, or NULL, for a query with the video as `v` and its row of `kept` as `c`. Half a film only plays when its
 * link doesn't.
 */
export const keptFile = sql`CASE WHEN c.file IS NOT NULL AND (c.state <> 'part' OR v.fails > 0) THEN json_object('id', c.id, 'file', json(c.file),
  'type', c.type, 'version', c.version, 'seconds', c.seconds, 'part', c.state = 'part', 'poster', c.poster,
  'captions', json(c.captions), 'chapters', json(c.chapters)) END`;
export const readKept = (text: string | null | undefined) => (text ? (JSON.parse(text) as KeptFile) : null);

/** Being watched is written down this often. */
const USED_MS = 5 * 60_000;

/** What is kept as a row of objects, or the part of it that was asked for. */
export function sendObjects(
  bucket: R2Bucket,
  what: { file: File; size: number; type: string; tag: string },
  request: Request,
  later: (work: Promise<unknown>) => void,
): Response {
  const reply = replyTo(request, what);
  if (!hasBody(request, reply)) return answerWith(reply, null);
  const { readable, writable } = new FixedLengthStream(reply.to - reply.from + 1);
  later(pour(bucket, what.file, reply.from, reply.to, writable));
  return answerWith(reply, readable);
}

/** The same for a film, which stays longer for being watched. */
export function sendKept(
  bucket: R2Bucket,
  db: Db,
  { id, file, type, version }: KeptFile,
  request: Request,
  later: (work: Promise<unknown>) => void,
): Response {
  const answer = sendObjects(bucket, { file, size: file.size, type, tag: version }, request, later);
  if (!answer.body) return answer;
  const now = Date.now();
  later(Promise.resolve(db.run(sql`UPDATE kept SET used_at = ${now} WHERE id = ${id} AND used_at < ${now - USED_MS}`)));
  return answer;
}
