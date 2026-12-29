// The part that keeps films on this device: the player asks it for them, and people tell it what to download. Pages
// know of it through device.ts, which brings it when it's needed.
import type { Readable } from '@sang/kit';
import { derive } from '@sang/kit';
import type { PlayableFilm } from '@sang/protocol';
import { native } from '@/app/native.ts';
import { prefs } from '@/app/prefs.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { browserKeeper } from './browser.ts';
import { canKeep, mine, tellFilms } from './device.ts';
import type { Keeper, KeepRules, Playing } from './keeper.ts';
import { phoneKeeper } from './phone.ts';
import { addressOf, infoOf, openFilm, whyNot } from './sites.ts';
import { type FilmCard, isOpened } from './wire.ts';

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
  made?.films.subscribe(() => tellFilms(made?.films.get() ?? null));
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

export const deviceFilms = {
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
  async film(key: string, { whole = false } = {}): Promise<PlayableFilm | null> {
    const here = keeper();
    if (!here) return null;
    here.start();
    const films = await first(here.films, PATIENCE_MS);
    const found = mine(films ?? [], me()).find((one) => one.key === key && one.bytes > 0);
    if (!found || (whole && found.state !== 'done') || !isOpened(found.film)) return null;
    return { ...found.film, url: '', expires: null };
  },

  keep(key: string, { card, room }: { card?: FilmCard; room?: string } = {}) {
    // The browser may clear what nobody asked it to keep. Its answer changes nothing for us.
    void navigator.storage?.persist?.().catch(() => {});
    keeper()?.keep({ key, film: card ?? null, room: room ?? null, who: me() });
  },
  pause: (key: string) => keeper()?.pause(key),
  remove: async (key: string) => keeper()?.remove(key, me()),
};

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
