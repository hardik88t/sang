// The service worker (src/sw), as a page sees it: started once the page is up, and asked to keep the app here.
import { createStore, type Readable } from '@sang/kit';
import type { Tell } from '@/sw/names.ts';

const fresh = createStore(false);
/** Another version of Sang is here whole. The next time this page loads, it's that one. */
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
  void register();
  await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  return true;
}

const tell = (worker: ServiceWorker | null, what: Tell) => worker?.postMessage(what);

/** Call it when the page has nothing better to do: the first time, the whole app is fetched. */
export async function keepShell(): Promise<void> {
  const found = await register();
  if (!found) return;
  // This page came from the newest one that's here, so the one that waits for it can go ahead.
  tell(found.waiting, 'take over');
  await controlled();
  tell(navigator.serviceWorker.controller, 'fill');

  found.addEventListener('updatefound', () => {
    const { installing } = found;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'installed') fresh.set(true);
    });
  });
  let looked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - looked < LOOK_MS) return;
    looked = Date.now();
    found.update().catch(() => {});
  });
}
