// What a film needs besides its own file when there's no connection: its picture, its captions, and the sound tracks
// people brought to it.
import { isDone } from '@sang/device-films';
import { isOpened } from '../wire.ts';
import { extraAt, extrasOf } from './place.ts';
import type { FilmRow } from './rows.ts';

/** One film at a time does this once, however often it's told. */
const busy = new Map<string, Promise<void>>();
export function keepExtras(row: FilmRow): Promise<void> {
  const next = (busy.get(row.id) ?? Promise.resolve()).then(() => keep(row)).catch(() => {});
  busy.set(row.id, next);
  return next;
}

async function keep(row: FilmRow) {
  const { id, film, kept, who } = row;
  if (!isOpened(film)) return;
  const audio = who.flatMap((name) => film.own[name]?.audio ?? []);
  // A sound track can be a hundred times what the others are. It comes after a film that someone downloaded.
  const sounds = kept && isDone(row) ? audio : [];
  const urls = [film.poster, ...film.captions.map(({ url }) => url), ...sounds.map(({ url }) => url)].flatMap(
    (url) => url ?? [],
  );
  const cache = await caches.open(extrasOf(id));
  for (const url of urls) {
    if (await cache.match(extraAt(url))) continue;
    const answer = await fetch(url).catch(() => null);
    if (answer?.ok) await cache.put(extraAt(url), answer).catch(() => {});
  }
  // A sound track its owner took back.
  const wanted = new Set([...urls, ...audio.map(({ url }) => url)].map(extraAt));
  for (const { url } of await cache.keys()) if (!wanted.has(url)) await cache.delete(url);
}
