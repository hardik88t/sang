import type { Held } from '@sang/film-jobs';
import { randomId } from '@sang/kit';
import { IsZip, type LinkFilm, linkFilm, Problem, type ProblemKind } from '@sang/library';
import type { Said } from '@sang/words';
import type { Env } from '../core/env.ts';
import { type FoundVideo, ofLink } from '../library/sites.ts';
import { jobOf } from './jobs.ts';

// Some links open only once. Asking such a link what it is was that once, so whoever asked holds on to the connection:
// for a few minutes a copy can still be made from it, by the same object, because a connection can't be handed over.

/** How long, and how much is read of it, how often, so the site doesn't hang up. */
export const HOLD = { ms: 4 * 60_000, everyMs: 15_000, bytes: 256 * 1024 };

/** What came of asking. Only plain things: an error loses what it knows on its way from one object to another. */
export type Looked =
  | { film: LinkFilm; until: number | null }
  | { problem: { kind: ProblemKind; text: Said; maybe: boolean }; isZip: boolean };

/** Asks a link, inside the object. `hold` keeps its connection, and says until when. */
export async function lookAt(link: string, hold: (open: Held) => Promise<number>): Promise<Looked> {
  let open: Held | null = null;
  try {
    const film = await linkFilm(
      link,
      (url, init) => fetch(url, init),
      (it) => {
        open = it;
      },
    );
    return { film, until: open && (await hold(open)) };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    const { kind, message: text, maybe } = error;
    return { problem: { kind, text, maybe }, isZip: error instanceof IsZip };
  }
}

/** Like `lookUp` for a link, and one that may open only once stays open. */
export async function lookAndHold(env: Env, link: string): Promise<FoundVideo> {
  const job = randomId(16);
  const looked = await jobOf(env, job).look(link);
  if ('problem' in looked) {
    const { kind, text, maybe } = looked.problem;
    throw looked.isZip ? new IsZip() : new Problem(kind, text, { maybe });
  }
  const { film, until } = looked;
  const found = ofLink(link, film);
  return until ? { ...found, info: { ...found.info, held: { job, until } } } : found;
}
