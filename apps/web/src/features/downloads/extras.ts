// What a film needs besides its own file when there's no connection: its picture, its captions, and the sound tracks
// people brought to it. The page and the app's films keep them the same way, for the service worker to give out.
import { isOpened, type KnownFilm } from './wire.ts';
import { extraAt, extrasOf } from './worker/place.ts';

export interface Beside {
  id: string;
  film: KnownFilm | null;
  who: readonly string[];
}

/** One film at a time does this once, however often it's told. */
const busy = new Map<string, Promise<unknown>>();
function next<T>(id: string, what: () => Promise<T>): Promise<T> {
  const turn = (busy.get(id) ?? Promise.resolve()).then(what);
  busy.set(
    id,
    turn.catch(() => {}),
  );
  return turn;
}

/**
 * `sounds`: the tracks too. One can be a hundred times what the others are, so they come after a film that someone
 * downloaded. False when one of them didn't come: their addresses last a day.
 */
export const keepExtras = (film: Beside, sounds: boolean): Promise<boolean> =>
  next(film.id, () => keep(film, sounds)).catch(() => true);
export const dropExtras = (id: string): Promise<unknown> => next(id, () => caches.delete(extrasOf(id))).catch(() => {});

async function keep({ id, film, who }: Beside, sounds: boolean): Promise<boolean> {
  if (!isOpened(film)) return true;
  const tracks = who.flatMap((name) => film.own[name]?.audio ?? []).map(({ url }) => url);
  const small = [film.poster, ...film.captions.map(({ url }) => url)].flatMap((url) => url ?? []);
  const cache = await caches.open(extrasOf(id));
  let all = true;
  for (const url of [...small, ...(sounds ? tracks : [])]) {
    if (await cache.match(extraAt(url))) continue;
    const answer = await fetch(url).catch(() => null);
    if (answer?.ok) await cache.put(extraAt(url), answer).catch(() => {});
    else if (tracks.includes(url)) all = false;
  }
  // A sound track its owner took back.
  const wanted = new Set([...small, ...tracks].map(extraAt));
  for (const { url } of await cache.keys()) if (!wanted.has(url)) await cache.delete(url);
  return all;
}
