// Where a film is in the browser's private files: `7` is its eighth piece, whole, and never changes again. `7.part` is
// one that's being filled. The worker writes them; the service worker and the page read whole ones by themselves.
/** One folder for each film. */
export const films = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('films', { create: true });
/** The pieces of one film. Fails when nothing of it is here. */
export const folder = async (id: string) => (await films()).getDirectoryHandle(id);

/** Poster, captions and such, which play along with the film. In a cache of its own, so they go when it goes. */
export const extrasOf = (id: string) => `sang:film:${id}`;
/** What one is kept as. Sang signs an address of its own anew each time, after the `?`: before that it stays the same. */
export function extraAt(url: string): string {
  const { origin, pathname, href } = new URL(url, location.origin);
  return origin === location.origin && pathname.startsWith('/media/') ? origin + pathname : href;
}
