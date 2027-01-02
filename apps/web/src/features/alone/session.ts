import { createStore, livingTimers, shallowEqual } from '@sang/kit';
import { SITE_RULES } from '@sang/room';
import { RoomClient } from '@sang/room-client';
import { localRoom } from '@sang/room-client/local';
import { makePlayback } from '@sang/sync';
import { t } from '@sang/words';
import { sentence } from '@/app/api.ts';
import { native } from '@/app/native.ts';
import { type AloneFilm, type AloneSession, currentAlone, type Pick, setAlone } from '@/app/room.ts';
import { say } from '@/ui';
import { startPlayback } from '../playback/playback.ts';
import { steady } from '../playback/player/player.ts';
import { goOn, itemOf, joined, take } from '../queue/carry.ts';
import { ownFilms, savePlaceNow } from './films.ts';
import { readKept, writeKept } from './taken.ts';

/** Before this second it's only a look, not a place to come back to. */
const PLACE_FROM_S = 5;

/** Someone watching alone, or the one there is. Whoever comes in here has left their room. */
export function watchAlone(me: string): AloneSession {
  const now = currentAlone.get();
  if (now) return now;
  const films = ownFilms();
  const timers = livingTimers(steady);
  const client = new RoomClient({
    timers,
    connect: localRoom({
      timers,
      parts: [makePlayback],
      config: { id: 'alone', name: '', site: SITE_RULES, own: {}, maxPeople: null },
      who: { account: me, name: me },
      ask: films.ask,
    }),
  });
  const playback = startPlayback(client, { native: native(), source: films.source, alone: true, timers });
  const { player } = playback;
  const film = createStore<AloneFilm>({ is: 'opening', key: '' }, shallowEqual);
  let picks = 0;

  async function play({ key, list, shuffle = false, at }: Pick) {
    const pick = ++picks;
    const newest = () => pick === picks && currentAlone.get() === session;
    film.set({ is: 'opening', key });
    const kept = list || at !== undefined ? null : readKept();
    try {
      const [found] = await Promise.all([films.open(key), joined(player)]);
      if (!newest()) return;
      if (kept?.along.item.key === key) {
        await goOn(player, kept);
        return;
      }
      player.ask({ do: 'put', item: itemOf(found), pos: at ?? found.at, play: true });
    } catch (error) {
      if (newest()) film.set({ is: 'failed', key, text: sentence(error) });
      return;
    }
    if (!list) return;
    try {
      const { following } = await import('../queue/bring.ts');
      const { items, earlier, name } = await following(list, key, shuffle);
      if (newest()) player.ask({ do: 'around', items, earlier, ...(name ? { name } : {}) });
    } catch {
      if (newest()) say(t('The rest of the playlist couldn’t be found'), { bad: true });
    }
  }

  // The page follows the film: the queue moves on, or someone presses another one in it.
  const follow = player.room.subscribe(() => {
    const on = player.room.get().film;
    const { is, key } = film.get();
    if (on && (is === 'opening' ? on.key === key : on.key !== key)) film.set({ is: 'on', key: on.key });
  });

  const keep = () => {
    const taken = take(player);
    if (taken) writeKept(taken);
  };
  const closing = () => {
    keep();
    const { length } = player.clock.get();
    const on = player.room.get().film;
    const at = player.time();
    if (on && length && at >= PLACE_FROM_S) savePlaceNow({ key: on.key, at, length });
  };
  const hidden = () => document.visibilityState === 'hidden' && closing();
  // A phone may end a page it put away without another word.
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', closing);

  const session: AloneSession = {
    playback,
    film,
    play: (pick) => void play(pick),
    end() {
      follow();
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', closing);
      playback.stop();
      client.leave();
      writeKept(null);
    },
  };
  setAlone(session);
  client.join();
  return session;
}
