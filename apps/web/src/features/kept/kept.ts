import { type FilmWork, type KeptFilm, routes } from '@sang/protocol';
import { heard, type Phrase, t } from '@sang/words';
import { queryOptions } from '@tanstack/react-query';
import { api, ask, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import type { VideoData } from '@/screens/video/Video.tsx';
import { bytes, type JobView, say, span, until } from '@/ui';

// Sang's own copy of a film, which plays when its link doesn't.

const { kept } = routes;

/** How far it is comes by asking. That it's here, or failed, is told: `film.changed`. */
export const ASK_MS = 3_000;
export const keptQuery = (key: string, room?: string) =>
  queryOptions({
    ...ask(kept.get, { key, ...(room ? { room } : {}) }),
    refetchInterval: ({ state }) => (state.data?.work ? ASK_MS : false),
  });

async function change(key: string, work: () => Promise<KeptFilm>, room?: string) {
  try {
    const now = await work();
    const { queryKey } = keptQuery(key, room);
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, now);
  } catch (error) {
    say(sentence(error), { bad: true });
  }
}
/** `room`: being in the room it's on in is enough to ask for it. */
export const keepFilm = (key: string, room?: string) =>
  change(key, () => api(kept.keep, { key, ...(room ? { room } : {}) }), room);
/** Stops it, or deletes it. */
export const letFilmGo = (key: string) => change(key, () => api(kept.remove, { key }));

const DOING: Record<FilmWork['doing'], Phrase> = {
  copy: 'Copying',
  convert: 'Making it play everywhere',
  shrink: 'Making it smaller',
};

/** What is being done to a film, as every page shows it. */
export const jobView = (work: FilmWork, onCancel?: () => void): JobView => ({
  state: work.state,
  doing: t(DOING[work.doing]),
  ...(work.state === 'running' ? { part: work.pct / 100 } : {}),
  ...(work.place ? { place: work.place } : {}),
  ...(onCancel ? { onCancel } : {}),
});

/** What brings the rest of a film whose link stopped. */
const rest = (why: string | null) =>
  [
    ...(why ? [`${heard(why)}.`] : []),
    t('If you get a new link to the same film, add it and keep a copy: that brings only the rest'),
  ].join(' ');

/** How a film stands, as the video's page shows it. Nothing on a Sang that keeps no films. */
export function copyOf(key: string, film: KeptFilm, now: number): VideoData['copy'] {
  const { state, why, mine, work, half, goesAt } = film;
  const again = () => void keepFilm(key);
  if (state === 'off') return undefined;
  if (state === 'never') return { state, ...(why ? { note: heard(why) } : {}) };
  if (state === 'none') return { state };
  if (state === 'failed') return { state: 'none', job: { state, doing: '', why: why && heard(why), onRetry: again } };
  // Making it smaller is the admin's to stop, and stopping that isn't deleting it.
  const stops = mine && work?.doing !== 'shrink';
  const partly = half && { part: half.pct / 100, partly: t('plays up to {time}', { time: span(half.until) }) };
  const job = work
    ? jobView(work, stops ? () => void letFilmGo(key) : undefined)
    : partly && { state: 'paused' as const, doing: t('Stopped partway'), why: rest(why), ...partly, onCarryOn: again };
  const size = film.bytes ? `${bytes(film.bytes)}, ` : '';
  return {
    state: state === 'coming' ? 'making' : 'kept',
    note: [
      `${size}${goesAt ? t('deleted by itself {when}', { when: until(goesAt, now) }) : t('here for good')}`,
      ...(why && !half ? [heard(why)] : []),
    ].join('. '),
    // Stopping the rest of half a film comes first: the same tap would only do that.
    fixed: !mine || Boolean(half && work),
    ...(job ? { job } : {}),
  };
}
