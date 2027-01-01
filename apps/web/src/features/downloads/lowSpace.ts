// Says it when this device is full, or almost, and a film could go to make room. Once a day at most, for a moment, and
// the film goes on.
import { type Phrase, t } from '@sang/words';
import { meQuery, queryClient } from '@/app/queries.ts';
import { currentAlone, currentRoom } from '@/app/room.ts';
import { say } from '@/ui';
import { filmsHere } from './device.ts';
import { deviceFilms } from './films.ts';
import { type Short, shortOf } from './space.ts';
import { spaceSheet } from './spaceSheet.ts';

const PLACE = 'sang:space-said';
const DAY_MS = 24 * 3600_000;
/** How often the phone is asked how much is left. */
const LOOK_MS = 60_000;

const WORDS: Record<Short, Phrase> = {
  film: 'There’s no space here to save this film whole',
  downloads: 'There’s no space here for your downloads',
  low: 'This device is almost full',
};

/** The film that's on, in a room or alone. It may play from its site, and then nothing here knows that it does. */
export const filmOn = () => (currentRoom.get() ?? currentAlone.get())?.playback.player.movie.get().opened?.key ?? null;

function saidLately(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(PLACE)) < DAY_MS;
  } catch {
    return false;
  }
}

export function watchSpace() {
  let free: number | null = null;
  let said = false;
  const look = () => {
    const films = filmsHere.get();
    if (said || !films || document.visibilityState !== 'visible' || spaceSheet.get()) return;
    const who = queryClient.getQueryData(meQuery.queryKey)?.viewer?.username;
    if (!who) return;
    const short = shortOf(films, deviceFilms.mine(films), { who, on: filmOn(), free, now: Date.now() });
    if (!short || saidLately()) return;
    said = true;
    setTimeout(() => {
      said = false;
    }, DAY_MS);
    try {
      localStorage.setItem(PLACE, String(Date.now()));
    } catch {}
    say(t(WORDS[short]), { action: { label: t('Free up space'), onClick: () => spaceSheet.set(true) } });
  };
  const ask = async () => {
    free = await deviceFilms.free().catch(() => null);
    look();
  };
  filmsHere.subscribe(look);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void ask());
  setInterval(() => document.visibilityState === 'visible' && void ask(), LOOK_MS);
  void ask();
}
