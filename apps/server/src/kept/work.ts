import { isOver, type JobState, type Step } from '@sang/film-jobs';
import type { FilmWork } from '@sang/protocol';
import { sql } from 'drizzle-orm';

/** The last job of a film as JSON, or NULL, for a query with the row of `kept` as `c`. */
export const lastJob = sql`(SELECT json_object('kind', j.kind, 'state', j.state, 'step', j.step, 'pct', j.pct, 'place',
    (SELECT count(*) FROM film_jobs q WHERE q.ended_at IS NULL AND q.user_id = j.user_id AND q.kind = j.kind
      AND q.state = 'queued' AND q.created_at <= j.created_at))
  FROM film_jobs j WHERE j.film = c.id ORDER BY j.created_at DESC LIMIT 1)`;

interface Job {
  kind: string;
  state: JobState;
  step: Step;
  pct: number;
  place: number;
}
const DOING: Partial<Record<Step, FilmWork['doing']>> = {
  open: 'copy',
  carry: 'copy',
  pull: 'copy',
  inflate: 'copy',
  stream: 'copy',
  unpack: 'unpack',
};

/** What is being done to a film now. A copy that's here only has to tidy up after itself. */
export function readWork(text: string | null, state: string): FilmWork | null {
  const job = text ? (JSON.parse(text) as Job) : null;
  if (!job || isOver(job.state) || (job.kind === 'copy' && state === 'ready')) return null;
  return {
    state: job.state as FilmWork['state'],
    doing: job.kind === 'shrink' ? 'shrink' : (DOING[job.step] ?? 'convert'),
    pct: job.pct,
    place: job.state === 'queued' ? job.place : null,
  };
}
