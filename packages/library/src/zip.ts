import { Fail, type FailureCode, listZip, siteOf, Trouble, type ZipFilm } from '@sang/film-jobs';
import type { Said } from '@sang/words';
import { type Fetch, Problem } from './ask.ts';
import type { Listed } from './drive.ts';
import { filmName, nameOfLink } from './names.ts';

const GB = 1024 ** 3;
export const MOST_ZIP_GB = 20;

export interface ZippedFilm {
  title: string;
  path: string;
  /** Another one when the zip changed there. */
  version: string;
  entry: ZipFilm;
}

const SAYS: Partial<Record<FailureCode, Said>> = {
  zip_broken: 'That isn’t a zip file, or it’s damaged',
  zip_empty: 'There are no videos in that zip',
  link_whole_only: 'That link doesn’t let Sang read part of the zip, which it needs to look inside',
  link_changed: 'The zip changed since it was opened. Open it again',
  not_https: 'Only https links can play here.',
};

/** What went wrong at a link, for people. */
export function problemOf(error: unknown): unknown {
  if (error instanceof Trouble)
    return new Problem('busy', 'That link’s site doesn’t answer as it should. Try again in a while.');
  if (!(error instanceof Fail)) return error;
  if (error.code === 'zip_too_big')
    return new Problem(
      'wrong',
      `That zip is ${Math.ceil(Number(error.message) / GB)} GB. Sang takes zips up to ${MOST_ZIP_GB} GB`,
    );
  const said = SAYS[error.code];
  return said ? new Problem('wrong', said) : new Problem('gone', 'That link doesn’t open. It may have expired');
}

/** The films in a zip, read from the list at its end. The rest of the zip isn't asked for. */
export async function zipFilms(link: string, fetch: Fetch): Promise<Listed<ZippedFilm> & { size: number }> {
  try {
    const site = siteOf({ kind: 'link', url: link }, { fetch });
    const { films, size } = await listZip(site, { most: MOST_ZIP_GB * GB, signal: AbortSignal.timeout(60_000) });
    return {
      name: nameOfLink(link),
      size,
      more: false,
      films: films.map((entry) => ({
        title: filmName(entry.name.split('/').pop() ?? '') || 'Video',
        path: entry.name,
        version: `${entry.size.toString(36)}-${entry.packed.toString(36)}-${entry.at.toString(36)}`,
        entry,
      })),
    };
  } catch (error) {
    throw problemOf(error);
  }
}
