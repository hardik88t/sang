// A zip's films, each copied straight out of the zip at its link, as a film of its
// own. Nothing copies the zip itself: the first film is here long before the last
// one, and a link that stops halfway leaves the films that came.

import type { ZipWork } from './job.ts';
import { isOver } from './job.ts';
import { sure } from './sure.ts';
import type { Ctx, Next } from './work.ts';

const LOOK_AGAIN_MS = 15_000; // should nobody say that a film is done
const AT_ONCE = 3; // one coming in, and others being made into MP4s

/** Steps in which a film's bytes are still coming from the link. */
const COMING = new Set(['open', 'pull']);

export async function unpack(ctx: Ctx<ZipWork>): Promise<Next> {
  const {
    work,
    job,
    ports: { book },
  } = ctx;
  const states = await book.jobs(work.going.map((g) => g.job));
  let coming = 0;
  const still: ZipWork['going'] = [];
  for (const g of work.going) {
    const now = states.get(g.job);
    if (!now || now.state === 'cancelled' || now.state === 'failed') work.missed++;
    else if (!isOver(now.state)) {
      still.push(g);
      if (now.state !== 'running' || COMING.has(now.step)) coming++;
    }
  }
  work.going = still;
  while (work.next < work.films.length && !coming && work.going.length < AT_ONCE) {
    const made = await book.unpack(
      { film: job.film, who: job.who, job: job.id, url: work.url },
      sure(work.films[work.next]),
    );
    work.next++;
    if (made) {
      work.going.push(made);
      coming++;
    }
    // Written down film by film, or a restart would start one twice.
    await ctx.save();
  }
  await ctx.save();
  ctx.moved();
  await ctx.progress(((work.next - work.going.length) / work.films.length) * 100);
  return work.next >= work.films.length && !work.going.length ? 'end' : { later: LOOK_AGAIN_MS };
}
