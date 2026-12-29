// A film's bytes from its own site, and the small files that go with it.
import { type Answer, Trouble } from '@sang/device-films';
import { isOpened } from '../wire.ts';
import { extrasOf } from './folders.ts';
import type { FilmRow } from './rows.ts';

/** Is there a site that answers, though not to a page of ours? */
const answers = (url: string, signal: AbortSignal) =>
  fetch(url, { mode: 'no-cors', cache: 'no-store', headers: { range: 'bytes=0-0' }, signal }).then(
    (response) => response.body?.cancel().then(() => true) ?? true,
    () => false,
  );

export async function get(url: string, from: number, to: number | null, signal: AbortSignal): Promise<Answer> {
  let response: Response;
  try {
    // Kept here already, so the browser needn't keep it a second time.
    const headers = { range: `bytes=${from}-${to === null ? '' : to - 1}` };
    response = await fetch(url, { headers, signal, cache: 'no-store' });
  } catch (error) {
    // A browser says the same of a dead site and of one that lets no page read its films.
    if (!signal.aborted && navigator.onLine && (await answers(url, signal))) throw new Trouble('closed');
    throw error;
  }
  return {
    status: response.status,
    header: (name) => response.headers.get(name),
    body: bytesOf(response),
  };
}

/** Safari can't loop over a body. */
async function* bytesOf({ body }: Response): AsyncGenerator<Uint8Array> {
  const reader = body?.getReader();
  if (!reader) return;
  try {
    for (let got = await reader.read(); !got.done; got = await reader.read()) yield got.value;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** The poster, the captions and sound of its own files: small, and a film without a connection needs them. */
export async function keepExtras({ id, film }: FilmRow): Promise<void> {
  if (!isOpened(film)) return;
  const urls = [film.poster, ...film.captions.map(({ url }) => url), ...film.audio.map(({ url }) => url)];
  const cache = await caches.open(extrasOf(id));
  for (const url of urls) {
    if (!url || (await cache.match(url))) continue;
    const answer = await fetch(url).catch(() => null);
    if (answer?.ok) await cache.put(url, answer).catch(() => {});
  }
}
