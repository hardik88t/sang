// When this device runs out of space, and what of it someone can have back.
import type { FilmHere, SavedFilm } from './device.ts';

/** From here down a device is almost full. Of a film in good quality it is half an hour. */
export const LOW = 1e9;
/** A film that couldn't be saved when it was opened plays from its site, and nothing here says any more that it's on. */
const JUST_NOW_MS = 10 * 60_000;

/** There's no space for it, or only for a part. */
const isStuck = ({ why, tight, state }: Pick<SavedFilm, 'why' | 'tight' | 'state'>) =>
  state !== 'done' && (tight || why === 'full');

export interface Clearable {
  /** Here only because they were watched. */
  watched: FilmHere[];
  /** Downloaded: they go only when someone picks them. */
  own: FilmHere[];
}
/**
 * What this person can clear: never what plays, or the film that is `on`, and nothing that somebody else here has too, as
 * that gives no space back. The largest first.
 */
export function clearable(films: readonly FilmHere[], on: string | null): Clearable {
  const free = films
    .filter(({ key, playing, bytes, who }) => key !== on && !playing && bytes > 0 && who.length === 1)
    .sort((a, b) => b.bytes - a.bytes);
  return { watched: free.filter(({ kept }) => !kept), own: free.filter(({ kept }) => kept) };
}
export const sizeOf = (films: readonly FilmHere[]) => films.reduce((sum, { bytes }) => sum + bytes, 0);

export type Short = 'film' | 'downloads' | 'low';
/** What there's no space for, when clearing something would help. `free`: null when this device doesn't say. */
export function shortOf(
  all: readonly SavedFilm[],
  films: readonly FilmHere[],
  { who, on, free, now }: { who: string; on: string | null; free: number | null; now: number },
): Short | null {
  const { watched, own } = clearable(films, on);
  // To delete the one that should come makes no space for it.
  if (![...watched, ...own].some((film) => !isStuck(film))) return null;
  const stuck = all.filter((film) => film.who.includes(who) && isStuck(film));
  if (stuck.some(({ key, playing, used }) => playing || key === on || used > now - JUST_NOW_MS)) {
    return stuck.every(({ kept, playing, key }) => kept && !playing && key !== on) ? 'downloads' : 'film';
  }
  if (stuck.some(({ kept }) => kept)) return 'downloads';
  return free !== null && free < LOW ? 'low' : null;
}
