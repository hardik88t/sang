// Films on this device, for the rest of the app: the player, the Library's pages, Downloads.
import { total, type Why } from '@sang/device-films';
import type { Readable } from '@sang/kit';
import { derive } from '@sang/kit';
import type { PlayableFilm } from '@sang/protocol';
import { ApiError } from '@/app/api.ts';
import { native } from '@/app/native.ts';
import { prefs } from '@/app/prefs.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { browserKeeper, canKeep } from './browser.ts';
import type { Keeper, KeepRules, Playing, SavedFilm } from './keeper.ts';
import { phoneKeeper } from './phone.ts';
import { addressOf, infoOf, openFilm, whyNot } from './sites.ts';

/** The player waits this long for this device. Then it plays from the film's own site. */
const PATIENCE_MS = 3000;

const rules = derive([prefs], ({ tidy, wifiOnly }): KeepRules => ({ tidy, wifiOnly }));
let made: Keeper | null | undefined;
/** Null in a browser that can't keep files. */
function keeper(): Keeper | null {
  if (made !== undefined) return made;
  const phone = native().films;
  made = phone
    ? phoneKeeper(phone, { open: openFilm, address: addressOf, why: whyNot }, rules.get())
    : canKeep()
      ? browserKeeper(rules.get())
      : null;
  let last = rules.get();
  prefs.subscribe(() => {
    const now = rules.get();
    if (now.tidy !== last.tidy || now.wifiOnly !== last.wifiOnly) made?.rule(now);
    last = now;
  });
  window.addEventListener('online', () => made?.poke());
  return made;
}

const me = () => queryClient.getQueryData(meQuery.queryKey)?.viewer?.username ?? '';
const NOTHING: Readable<readonly SavedFilm[] | null> = { get: () => [], subscribe: () => () => {} };

export interface FilmHere extends SavedFilm {
  /** Bytes of it that are here. */
  bytes: number;
}
export type { Playing, SavedFilm, Why };

/** Who may see what: on a shared device, each person their own. */
export const mine = (films: readonly SavedFilm[], who: string): FilmHere[] =>
  films
    .filter((film) => film.who.includes(who))
    .map((film) => ({ ...film, bytes: total(film.have) }))
    // One that was opened and never got anywhere isn't here.
    .filter((film) => film.bytes > 0 || film.kept);

export const deviceFilms = {
  /** False: this browser can't, so nothing offers it. */
  get can() {
    return keeper() !== null;
  },
  /** Everybody's. Pages show `mine` of them. Null until this device has looked. */
  get films(): Readable<readonly SavedFilm[] | null> {
    return keeper()?.films ?? NOTHING;
  },
  start: () => keeper()?.start(),

  /**
   * An address of this device for a film that starts to play, or null: then it plays from `film.url`. While it plays
   * it's saved, whole. Call `leave` when the player is done with it.
   */
  async source(film: PlayableFilm, room: string | null = null): Promise<Playing | null> {
    const here = keeper();
    if (!here || film.kind !== 'file') return null;
    const { key, version, url } = film;
    return here.play({ key, version, film: infoOf(film), url, room, who: me() }, PATIENCE_MS);
  },
  /** The film as it was opened last, for when Sang can't be asked. Its address is empty: ask `source`. */
  async film(key: string): Promise<PlayableFilm | null> {
    const here = keeper();
    if (!here) return null;
    here.start();
    const films = await first(here.films, PATIENCE_MS);
    const found = mine(films ?? [], me()).find((one) => one.key === key && one.bytes > 0);
    return found?.film ? { ...found.film, url: '', expires: null } : null;
  },
  /** This film here, for a page that shows it. */
  of: (key: string): Readable<SavedFilm | null> =>
    derive([deviceFilms.films], (films) => films?.find((film) => film.key === key) ?? null),

  /** Downloads a film, or carries on with it, or keeps what's here already. */
  keep(key: string, { film = null, room = null }: { film?: PlayableFilm | null; room?: string | null } = {}) {
    // The browser may clear what nobody asked it to keep. Its answer changes nothing for us.
    void navigator.storage?.persist?.().catch(() => {});
    keeper()?.keep({ key, film: film && infoOf(film), room, who: me() });
  },
  pause: (key: string) => keeper()?.pause(key),
  remove: async (key: string) => keeper()?.remove(key, me()),
};

/** What Sang can't be asked about without a connection, this device may know. Throws what it was given when not. */
export async function orKept(key: string, error: unknown): Promise<PlayableFilm> {
  const kept = error instanceof ApiError && error.code === 'offline' ? await deviceFilms.film(key) : null;
  if (!kept) throw error;
  return kept;
}

/** The first value that isn't null, if it comes in time. */
const first = <T>(store: Readable<T | null>, ms: number) =>
  new Promise<T | null>((resolve) => {
    const look = () => {
      const now = store.get();
      if (now === null) return;
      stop();
      clearTimeout(late);
      resolve(now);
    };
    const stop = store.subscribe(look);
    const late = setTimeout(() => {
      stop();
      resolve(null);
    }, ms);
    look();
  });
