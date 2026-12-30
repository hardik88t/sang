// The service worker (src/sw), as a page sees it: started once the page is up, and asked to keep the app here.
import { createStore, type Readable } from '@sang/kit';
import { isBefore, SHELLS, type Tell } from '@/sw/names.ts';
import { nothingFirst } from '@/ui';

const fresh = createStore(false);
/** A newer version of Sang than this page is here whole. */
export const newVersion: Readable<boolean> = fresh;

/** A tab can stay open for weeks. */
const LOOK_MS = 30 * 60_000;

let started: Promise<ServiceWorkerRegistration | null> | null = null;

/** In development there is none: files change all the time there. */
function register(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return Promise.resolve(null);
  started ??= navigator.serviceWorker.register('/sw.js').catch(() => null);
  return started;
}

/** Resolves once requests of this page go through it, which is how films play from this device. */
export async function controlled(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return false;
  // The worker of the Sang before this one knows nothing of these films. It's gone with the next page.
  if (navigator.serviceWorker.controller) return !(await caches.keys()).some(isBefore);
  const took = new Promise((resolve) =>
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
  );
  // A browser told to keep nothing says no at once.
  if (!(await register())) return false;
  await took;
  return true;
}

const tell = (worker: ServiceWorker | null, what: Tell) => worker?.postMessage(what);

/** The page and its main script are of one build. */
const MAIN = () => document.querySelector<HTMLScriptElement>('script[type=module]')?.getAttribute('src') ?? '';

/** A worker's own build is here whole before it waits. Most pages come from the server, and are of that build already. */
async function isOfNewest(): Promise<boolean> {
  const newest = (await caches.keys()).filter((name) => name.startsWith(SHELLS)).at(-1);
  const page = newest && (await (await caches.open(newest)).match('/'));
  return !page || (await page.text()).includes(MAIN());
}

/** What plays a film that a browser can't play by itself, for every build that takes over while this page is open. */
export async function keepForFilms(): Promise<void> {
  if (!(await controlled())) return;
  const ask = () => tell(navigator.serviceWorker.controller, 'films');
  navigator.serviceWorker.addEventListener('controllerchange', ask);
  ask();
}

/** Call it when the page has nothing better to do: the first time, the whole app is fetched. */
export async function keepShell(): Promise<void> {
  const found = await register();
  if (!found) return;
  const settle = async (worker: ServiceWorker) => {
    if (await isOfNewest()) tell(worker, 'take over');
    else fresh.set(true);
  };
  const follow = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') void settle(worker);
    });
  found.addEventListener('updatefound', () => follow(found.installing));
  follow(found.installing);
  if (found.waiting) await settle(found.waiting);
  await controlled();
  // A newcomer's first film starts right now, and on a slow line the whole app would hold it up for seconds.
  await nothingFirst();
  tell(navigator.serviceWorker.controller, 'fill');

  let looked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - looked < LOOK_MS) return;
    looked = Date.now();
    found.update().catch(() => {});
  });
}
