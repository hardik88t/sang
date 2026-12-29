// The part that keeps films on this device: the player asks it for them, and people tell it what to download. Pages
// know of it through device.ts, which brings it when it's needed.
import { derive } from '@sang/kit';
import type { PlayableFilm } from '@sang/protocol';
import { native } from '@/app/native.ts';
import { prefs } from '@/app/prefs.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { say } from '@/ui';
import { browserKeeper } from './browser.ts';
import { canKeep, cannotKeep, looked, mine, tellFilms } from './device.ts';
import type { Keeper, KeepRules, Playing, SavedFilm } from './keeper.ts';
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
      ? browserKeeper(rules.get(), cannotKeep)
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
  mine: (all: readonly SavedFilm[] | null) => mine(all ?? [], me()),
  start: () => keeper()?.start(),
  /** Someone looks at what's here: what waits after a trouble tries again. */
  look() {
    keeper()?.start();
    keeper()?.poke();
  },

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
    const found = (await looked(me())).find((one) => one.key === key && one.bytes > 0);
    if (!found || (whole && found.state !== 'done') || !isOpened(found.film)) return null;
    const { own, ...film } = found.film;
    const who = me();
    return { ...film, called: film.title, audio: [], at: 0, ...own[who], who, url: '', expires: null };
  },

  keep(key: string, { card, room }: { card?: FilmCard; room?: string } = {}) {
    // The browser may clear what nobody asked it to keep. Its answer changes nothing for us.
    void navigator.storage?.persist?.().catch(() => {});
    const who = me();
    const { title, ...about } = card ?? { title: '', length: null, poster: null };
    const film = card ? { ...about, own: { [who]: { title } } } : null;
    keeper()?.keep({ key, film, room: room ?? null, who });
  },
  pause: (key: string) => keeper()?.pause(key),
  remove: async (key: string) => keeper()?.remove(key, me()),
  async toFile(key: string, title: string) {
    // The app answers when the copy is there. A browser only starts it, and shows how far it is itself.
    if (native().films) say(`“${title}” is being copied. A long film takes a while`);
    const where = await keeper()
      ?.toFile(key, title)
      .catch(() => null);
    if (where) say(`“${title}” ${where}`);
    else say(`“${title}” couldn’t be saved as a file. Is there enough space on this device?`, { bad: true });
  },
  free: async () => (await keeper()?.free()) ?? null,
};
