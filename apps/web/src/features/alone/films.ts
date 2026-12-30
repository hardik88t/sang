// What the server has to say to someone watching alone. In a room the room asks it.

import { type Asks, type PlayableFilm, type RouteInput, routes } from '@sang/protocol';
import type { RoomPorts } from '@sang/room';
import type { Said } from '@sang/words';
import { api, sentence } from '@/app/api.ts';
import { orKept } from '../downloads/device.ts';
import { serverFilms } from '../playback/source.ts';

const FRESH_MS = 60_000;

/** Both the room in this page and its player ask what a film is, one right after the other. One answer is enough. */
export function ownFilms() {
  let last: { key: string; at: number; film: Promise<PlayableFilm> } | null = null;
  function open(key: string, again = false): Promise<PlayableFilm> {
    if (!again && last?.key === key && Date.now() - last.at < FRESH_MS) return last.film;
    const asked = api(routes.films.open, { key, ...(again ? { again } : {}) });
    const mine = { key, at: Date.now(), film: asked.catch((error) => orKept(key, error)) };
    last = mine;
    mine.film.catch(() => {
      if (last === mine) last = null;
    });
    return mine.film;
  }
  const answers: { [K in keyof Asks]: (input: Asks[K]['in']) => Promise<Asks[K]['out']> } = {
    async 'film.open'({ key }) {
      try {
        const { title, kind, version, length, poster } = await open(key);
        return {
          ok: true,
          key,
          title,
          kind: kind === 'youtube' ? kind : 'film',
          version,
          ...(length ? { length } : {}),
          ...(poster ? { thumb: poster } : {}),
        };
      } catch (error) {
        // In the page's words already, and only this page is told.
        return { ok: false, text: sentence(error) as Said };
      }
    },
    'progress.save': async ({ key, at, length }) => {
      await api(routes.films.progress, { key, at, length });
      return undefined;
    },
  };
  const ask: RoomPorts['ask'] = (kind, input) => answers[kind](input);
  return { open, ask, source: serverFilms({ ask: open }) };
}

/** While the page closes. An ordinary call would be cut off with it. */
export function savePlaceNow(place: RouteInput<typeof routes.films.progress>) {
  const { path } = routes.films.progress;
  navigator.sendBeacon(path, new Blob([JSON.stringify(place)], { type: 'application/json' }));
}
