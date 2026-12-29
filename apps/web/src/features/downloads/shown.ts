// The films on this device in words, for the pages that show them.
import { total } from '@sang/device-films';
import type { VideoCard } from '@sang/protocol';
import type { DownloadsData } from '@/screens/you/Downloads.tsx';
import { bytes, type FilmView, type JobView, span } from '@/ui';
import { filmView } from '../library/view.ts';
import type { FilmHere, SavedFilm, Why } from './device.ts';
import { savedView } from './saved.ts';

/** Why a film doesn't come, and what happens next. */
export const WHY: Record<Why, string> = {
  network: 'No connection to its site. It goes on when there is one.',
  limited: 'Its site wants a break. It goes on by itself in a few minutes.',
  refused: 'Its site says no for now, as Google does when a film was opened a lot today. Sang tries again in an hour.',
  gone: 'It isn’t there any more, or it isn’t shared with you any more.',
  closed: 'Its site doesn’t let it be downloaded.',
  full: 'This device is full. It goes on when there’s space.',
  disk: 'This device’s storage doesn’t answer. Sang tries again by itself.',
  changed: 'Its file was replaced, so it starts again.',
};

export interface JobActs {
  keep: () => void;
  pause: () => void;
}

/** One that isn't all here. */
export function jobOf(film: FilmHere, { keep, pause }: JobActs): JobView {
  const { size, why, speed } = film;
  const part = size ? { part: film.bytes / size } : {};
  const again = why === 'closed' ? {} : { onRetry: keep };
  switch (film.state) {
    case 'waiting':
      return { doing: 'Waiting', state: 'queued', ...part, onPause: pause, ...(why ? { why: WHY[why] } : {}) };
    case 'saving': {
      const rest = size && speed > 0 ? { partly: `${span((size - film.bytes) / speed)} left` } : {};
      const doing = film.kept ? 'Downloading' : 'Saving while it plays';
      return {
        ...{ doing, state: 'running', ...part, ...(film.kept ? { onPause: pause } : {}) },
        ...(why ? { why: WHY[why] } : rest),
      };
    }
    case 'failed':
      return { doing: '', state: 'failed', why: why && WHY[why], ...again };
    case 'paused':
      return { doing: 'Paused', state: 'paused', ...part, onCarryOn: keep };
    default:
      return { doing: 'Not all of it is here', state: 'paused', ...part, onCarryOn: keep };
  }
}

const DAY_MS = 24 * 3600_000;
/** When a film that nobody asked to keep goes by itself. */
function goes({ kept, used }: FilmHere, tidy: boolean, now: number): string {
  if (kept) return 'Stays until you delete it';
  if (!tidy) return 'Saved while you watched';
  const days = Math.ceil((used + 7 * DAY_MS - now) / DAY_MS);
  return days <= 1 ? 'Goes today' : `Goes in ${days} days if you don’t watch it`;
}

/** What it looks like: as the Library knows it now, if it does. */
export const viewOf = (film: FilmHere, card?: VideoCard): FilmView =>
  card && !card.closed ? filmView(card) : savedView(film);

interface Shown {
  /** Of the person who looks. */
  films: readonly FilmHere[];
  /** Of everyone who uses this device: what the others have shows only as bytes. */
  all: readonly SavedFilm[];
  cards: ReadonlyMap<string, VideoCard>;
  /** Bytes, when this device says so. A browser's own number isn't true. */
  free: number | null;
  tidy: boolean;
  now: number;
  acts: (film: FilmHere) => JobActs;
}
export function downloadsOf({ films, all, cards, free, tidy, now, acts }: Shown): DownloadsData {
  const inOrder = [...films].sort((a, b) => b.used - a.used);
  const withJob = (film: FilmHere) => ({ film: viewOf(film, cards.get(film.key)), job: jobOf(film, acts(film)) });
  const isRunning = ({ state }: FilmHere) => state === 'saving' || state === 'waiting';
  // What comes now is first, then those that wait: the one asked for first is the next one.
  const running = films
    .filter(isRunning)
    .sort((a, b) => Number(b.state === 'saving') - Number(a.state === 'saving') || a.used - b.used);
  return {
    here: inOrder
      .filter(({ state }) => state === 'done')
      .map((film) => ({
        ...viewOf(film, cards.get(film.key)),
        sub: `${goes(film, tidy, now)} · ${bytes(film.bytes)}`,
      })),
    running: running.map(withJob),
    part: inOrder.filter((film) => film.state !== 'done' && !isRunning(film)).map(withJob),
    used: films.reduce((sum, film) => sum + film.bytes, 0),
    others: all
      .filter(({ key }) => !films.some((film) => film.key === key))
      .reduce((sum, { have }) => sum + total(have), 0),
    free,
  };
}
