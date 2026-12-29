// The last answers of Sang, for when the next one doesn't come. Cleared when someone signs out.
import { ANSWERS } from './names.ts';

/** Who is here. Without it nothing opens. */
const ME = '/api/me';
/** What the first pages show. */
const LISTS = /^\/api\/(home|rooms|playlists|videos)(\/[^/]+)?$/;

/** How long the server may take before the last answer is shown. */
const PATIENCE_MS = { me: 1500, lists: 3500 };

export const isKept = (path: string) => path === ME || LISTS.test(path);

/** On a first visit the page asked who is here before this worker was there to hear the answer. */
export async function keepMe(): Promise<void> {
  const cache = await caches.open(ANSWERS);
  if (await cache.match(ME)) return;
  const me = await fetch(ME);
  if (me.ok) await cache.put(ME, me);
}

/**
 * Slow, and the last answer is better than none. With no connection only `ME` is answered: a page says that it's
 * offline and shows what plays anyway, which is of more use than a list of what doesn't.
 */
export async function answer(request: Request, wait: (work: Promise<unknown>) => void): Promise<Response> {
  const isMe = new URL(request.url).pathname === ME;
  // Opened when it's asked, not when it's answered: if they sign out in between, this goes with the cache they had.
  const coming = Promise.all([caches.open(ANSWERS), fetch(request)]).then(async ([cache, response]) => {
    if (response.ok) await cache.put(request.url, response.clone()).catch(() => {});
    if (response.status === 401) await caches.delete(ANSWERS);
    return response;
  });
  wait(coming.catch(() => {}));
  const late = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), isMe ? PATIENCE_MS.me : PATIENCE_MS.lists);
  });
  try {
    const first = await Promise.race([coming, late]);
    // A server that's down for a moment answers too, with a page of its own.
    if (first && !(isMe && first.status >= 500)) return first;
  } catch (error) {
    if (!isMe) throw error;
  }
  const kept = await (await caches.open(ANSWERS)).match(request.url);
  return kept ?? coming;
}
