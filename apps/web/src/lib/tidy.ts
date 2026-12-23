// Deletes films nobody watched on this device for 7 days, so what Sang saves by
// itself while you watch doesn't fill it up.
//
// Left alone: films downloaded by hand, one that's playing or being saved in any
// tab, and one waiting or paused in the download queue. The 7 days count from
// the first time this ran at the earliest, so films from before it get a week.
import { getDownloads } from './downloads';
import { listSavedFilms, removeUnusedFilm, type SavedFilmEntry } from './saver';

export const TIDY_DAYS = 7;
const SINCE = 'sang-tidy-since';

/** When this device's cleanup first ran; null if that can't be kept, and then nothing is deleted. */
export function tidySince(now = Date.now()): number | null {
  try {
    const had = Number(localStorage.getItem(SINCE));
    if (had > 0 && had <= now) return had;
    localStorage.setItem(SINCE, String(now));
    return Number(localStorage.getItem(SINCE)) || null;
  } catch {
    return null;
  }
}

/** Whether the cleanup may delete this film now. */
export function isStale(film: SavedFilmEntry, since: number, now = Date.now()): boolean {
  return !film.kept && now - Math.max(film.used, since) > TIDY_DAYS * 86_400_000;
}

/** Returns how many films went. */
export async function tidyDownloads(): Promise<number> {
  const since = tidySince();
  if (!since) return 0;
  const queued = (film: SavedFilmEntry) => [...getDownloads().items.values()].some((d) => d.state !== 'done' && (d.movie === film.movie || d.job.src === film.path));
  const stale = (film: SavedFilmEntry) => isStale(film, since) && !queued(film);
  let gone = 0;
  for (const film of await listSavedFilms()) {
    if (stale(film) && await removeUnusedFilm(film, stale)) gone++;
  }
  return gone;
}
