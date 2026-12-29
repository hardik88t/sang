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

/** A film straight out of its zip. One that is squeezed can only be read from its start. */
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
    fromStart: Boolean(film.squeezed),
    async bytes(from, to, signal) {
      const start = film.start ?? (await startOf(siteOf({ kind: 'link', url: link }, options), film, signal));
      if (film.start === undefined)
        later(
          db.run(sql`UPDATE source_videos SET entry = json_set(entry, '$.start', ${start})
            WHERE source_id = ${sourceId} AND video_id = ${key}`),
        );
      const { body } = await siteOf({ kind: 'entry', url: link, film, start }, options).ask(from, to, signal);
      return film.squeezed ? body.pipeThrough(new DecompressionStream('deflate-raw')) : body;
    },
  };
}
