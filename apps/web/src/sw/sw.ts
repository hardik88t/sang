/// <reference lib="webworker" />
// Between Sang's pages and the internet: it keeps the app on the device, and plays films that are here.
import { answer, isKept, keepMe } from './answers.ts';
import { orKept } from './extras.ts';
import { film } from './film.ts';
import type { Tell } from './names.ts';
import { fill, fillForFilms, forgetBefore, forgetOld, isPart, page, part } from './shell.ts';

declare const self: ServiceWorkerGlobalScope;

self.addEventListener('install', (event) => {
  // The first one takes over at once, so that a first film can be saved already. The app comes when the page is quiet.
  if (self.registration.active) event.waitUntil(fill());
});
self.addEventListener('activate', (event) => {
  // The browser then asks for a page while this worker starts, so it costs no time.
  const ahead = self.registration.navigationPreload?.enable();
  event.waitUntil(Promise.allSettled([forgetOld(), forgetBefore(), ahead]).then(() => self.clients.claim()));
});
self.addEventListener('message', (event) => {
  const told = event.data as Tell;
  if (told === 'fill') event.waitUntil(Promise.allSettled([fill(), keepMe()]));
  if (told === 'films') event.waitUntil(fillForFilms().catch(() => {}));
  if (told === 'take over') event.waitUntil(self.skipWaiting());
});

/** Not pages of the app, though a person can open them. */
const NOT_PAGES = /^\/(api|app|ws|media|film|version\.json|\.well-known)(\/|$)/;

/** What to do with a request, or nothing: then the browser goes on as if this weren't here. */
function answerTo(event: FetchEvent): Promise<Response> | null {
  const { request } = event;
  if (request.method !== 'GET') return null;
  const { origin, pathname } = new URL(request.url);
  const wait = (work: Promise<unknown>) => event.waitUntil(work);
  const isMedia = ['image', 'track', 'audio'].includes(request.destination);
  if (origin !== self.location.origin) return request.destination === 'image' ? orKept(request) : null;
  if (pathname.startsWith('/film/')) return film(request);
  if (request.mode === 'navigate') return NOT_PAGES.test(pathname) ? null : page(event, wait);
  if (isPart(pathname)) return part(pathname);
  if (isKept(pathname)) return answer(request, wait);
  return isMedia || pathname.startsWith('/api/') || pathname.startsWith('/media/') ? orKept(request) : null;
}

self.addEventListener('fetch', (event) => {
  const answered = answerTo(event);
  if (answered) event.respondWith(answered);
});
