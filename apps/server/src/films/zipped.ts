import { siteOf, startOf, type ZipFilm } from '@sang/film-jobs';
import { sql } from 'drizzle-orm';
import { read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { mimeOf, versionOf } from './mime.ts';
import type { Passing } from './passing.ts';

export interface Zipped {
  sourceId: string;
  /** The zip's own link. It never leaves the server. */
  link: string;
  /** Where in the zip it is, as JSON: `ZipFilm`, and once that's known `start`. */
  entry: string;
  info: string;
}

/** Where a film from a zip is. */
export const zipRow = (key: string) =>
  read<Zipped>(sql`
    SELECT s.id AS sourceId, s.ref AS link, sv.entry, v.info FROM source_videos sv JOIN sources s ON s.id = sv.source_id
    JOIN videos v ON v.id = sv.video_id WHERE sv.video_id = ${key} AND s.kind = 'zip' LIMIT 1`);

/** A film straight out of its zip. */
export function fromZip(
  db: Db,
  key: string,
  { sourceId, link, entry, info }: Zipped,
  later: (work: Promise<unknown>) => void,
): Passing {
  const film = JSON.parse(entry) as ZipFilm & { start?: number };
  const options = { fetch: (url: string, init?: RequestInit) => fetch(url, init) };
  return {
    size: film.size,
    type: mimeOf(JSON.parse(info) as VideoInfo) ?? 'application/octet-stream',
    tag: versionOf({ info }),
    async bytes(from, to, signal) {
      const start = film.start ?? (await startOf(siteOf({ kind: 'link', url: link }, options), film, signal));
      if (film.start === undefined)
        later(
          db.run(sql`UPDATE source_videos SET entry = json_set(entry, '$.start', ${start})
            WHERE source_id = ${sourceId} AND video_id = ${key}`),
        );
      const site = siteOf({ kind: 'entry', url: link, film, start }, options);
      if (!film.squeezed) return (await site.ask(from, to, signal)).body;
      const { body } = await site.ask(0, null, signal);
      return unpacked(body, from, to - from + 1);
    },
  };
}

/**
 * A part of a squeezed film. It can only be unpacked from its start, so what comes before the part is thrown away here.
 * That takes far less time than sending it to someone, and without it nobody could jump, come later or come back.
 */
function unpacked(packed: ReadableStream<Uint8Array>, from: number, length: number): ReadableStream<Uint8Array> {
  let at = 0;
  const part = new TransformStream<Uint8Array, Uint8Array>({
    transform(bytes, controller) {
      const wanted = bytes.subarray(Math.max(0, from - at), Math.max(0, from + length - at));
      at += bytes.length;
      if (wanted.length) controller.enqueue(wanted);
      if (at >= from + length) controller.terminate();
    },
  });
  return packed
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .pipeThrough(part)
    .pipeThrough(new FixedLengthStream(length));
}
