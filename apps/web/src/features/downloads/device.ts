// What the rest of the app knows of the films on this device. The part that keeps them (films.ts) comes by itself: no
// page waits for it, and a film plays without it.
import { total, type Why } from '@sang/device-films';
import { createStore, derive, type Readable } from '@sang/kit';
import type { PlayableFilm } from '@sang/protocol';
import { ApiError } from '@/app/api.ts';
import { native } from '@/app/native.ts';
import type { FilmCard, SavedFilm } from './wire.ts';

export type { FilmCard, SavedFilm, Why };

/** False: this browser can't, so nothing offers it. */
export const canKeep = () =>
  Boolean(native().films) ||
  ('serviceWorker' in navigator &&
    'locks' in navigator &&
    'BroadcastChannel' in window &&
    typeof navigator.storage?.getDirectory === 'function');

const films = createStore<readonly SavedFilm[] | null>(null);
/** Everybody's on this device. Pages show `mine` of them. Null until it has looked. */
export const filmsHere: Readable<readonly SavedFilm[] | null> = films;
/** For the part that keeps them. */
export const tellFilms = films.set;
export const filmHere = (key: string): Readable<SavedFilm | null> =>
  derive([films], (all) => all?.find((film) => film.key === key) ?? null);

export type FilmHere = SavedFilm & {
  /** Bytes of it that are here. */
  bytes: number;
};
/** Who may see what: on a shared device, each person their own. */
export const mine = (all: readonly SavedFilm[], who: string): FilmHere[] =>
  all
    .filter((film) => film.who.includes(who))
    .map((film) => ({ ...film, bytes: total(film.have) }))
    // One that was opened and never got anywhere isn't here.
    .filter((film) => film.bytes > 0 || film.kept);

/** Null when it can't be had, or this browser can't keep files. */
export const keeping = async () =>
  canKeep()
    ? import('./films.ts').then(
        (part) => part.deviceFilms,
        () => null,
      )
    : null;

/** What Sang can't be asked about, this device may know. Throws what it was given when not. */
export async function orKept(key: string, error: unknown): Promise<PlayableFilm> {
  const code = error instanceof ApiError ? error.code : null;
  const here = code === 'offline' || code === 'gone' ? await keeping() : null;
  // A film that left Sang still plays for who downloaded it, if nothing of it is missing.
  const kept = await here?.film(key, { whole: code === 'gone' });
  if (!kept) throw error;
  return kept;
}

/** What someone does with a film on this device. */
export const device = {
  /** Downloads it, or carries on, or keeps what's here already. `card`: what to show of it until its turn comes. */
  keep: async (key: string, more: { card?: FilmCard; room?: string } = {}) => (await keeping())?.keep(key, more),
  pause: async (key: string) => (await keeping())?.pause(key),
  remove: async (key: string) => (await keeping())?.remove(key),
};
