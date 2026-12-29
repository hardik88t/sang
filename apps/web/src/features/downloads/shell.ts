// The service worker (src/sw), as a page sees it: started once the page is up, and asked to keep the app here.
import { createStore, type Readable } from '@sang/kit';
import { SHELLS, type Tell } from '@/sw/names.ts';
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
  if (navigator.serviceWorker.controller) return true;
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
