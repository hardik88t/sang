// What the rest of the app knows of the films on this device. The part that keeps them (films.ts) comes by itself: no
// page waits for it, and a film plays without it.
import { total, type Why } from '@sang/device-films';
import { createStore, type Readable } from '@sang/kit';
import type { PlayableFilm } from '@sang/protocol';
import { ApiError } from '@/app/api.ts';
import { native } from '@/app/native.ts';
import { type FilmCard, type KnownFilm, nameFor, type SavedFilm } from './wire.ts';

export type { FilmCard, SavedFilm, Why };

let works = true;
/** Some browsers say only when it's tried. */
export const cannotKeep = () => {
  works = false;
};
/** False: this browser can't, so nothing offers it. */
export const canKeep = () =>
  Boolean(native().films) ||
  (works &&
    'serviceWorker' in navigator &&
    'locks' in navigator &&
    'BroadcastChannel' in window &&
    typeof navigator.storage?.getDirectory === 'function');

const films = createStore<readonly SavedFilm[] | null>(null);
/** Everybody's on this device. Pages show `mine` of them. Null until it has looked. */
export const filmsHere: Readable<readonly SavedFilm[] | null> = films;
/** For the part that keeps them. */
export const tellFilms = films.set;

export type FilmHere = Omit<SavedFilm, 'film'> & {
  /** By the name this person gave it. */
  film: (KnownFilm & Pick<FilmCard, 'title'>) | null;
  /** Bytes of it that are here. */
  bytes: number;
};
/** Who may see what: on a shared device, each person their own. */
export const mine = (all: readonly SavedFilm[], who: string): FilmHere[] =>
  all
    .filter((film) => film.who.includes(who))
    .map(({ film, ...one }) => ({
      ...{ ...one, bytes: total(one.have) },
      film: film && { ...film, title: nameFor(film, who) },
    }))
    // One that was opened and never got anywhere isn't here.
    .filter((film) => film.bytes > 0 || film.kept);

/** What it answers when it has looked, which is soon after Sang opens. A device that never does has none. */
export const looked = (who: string, ms = 3000) =>
  new Promise<FilmHere[]>((resolve) => {
    const tell = () => {
      stop();
      clearTimeout(late);
      resolve(mine(films.get() ?? [], who));
    };
    const stop = films.subscribe(tell);
    const late = setTimeout(tell, films.get() || !canKeep() ? 0 : ms);
  });

/** Asked for once: what's said to it by way of several requests for the same file doesn't arrive in order. */
let part: Promise<typeof import('./films.ts').deviceFilms | null> | null = null;
/** Null when it can't be had, or this browser can't keep files. */
export async function keeping() {
  if (!canKeep()) return null;
  part ??= import('./films.ts').then(
    ({ deviceFilms }) => deviceFilms,
    () => {
      part = null;
      return null;
    },
  );
  return part;
}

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
  /** All that this person has here. Only when it's gone may the page forget who they are. */
  async removeAll(who: string) {
    await looked(who);
    const theirs = (films.get() ?? []).filter((film) => film.who.includes(who));
    await Promise.all(theirs.map(({ key }) => device.remove(key)));
  },
  /** Bytes left, or null when this device doesn't say. */
  free: async () => (await (await keeping())?.free()) ?? null,
  toFile: async (key: string, title: string) => (await keeping())?.toFile(key, title),
};
