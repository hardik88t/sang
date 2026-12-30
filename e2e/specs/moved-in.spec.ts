// This Sang opens where the one before it was: its worker still answers there, and its films still take space.
import { SANG } from '../kit/beta.ts';
import { hasFilm, settles } from '../kit/device.ts';
import { expect, test } from '../kit/test.ts';
import { plays } from '../kit/watching.ts';

/** Everything goes through it to the server, and it keeps the app under its own name. */
const BEFORE = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => e.respondWith((async () => {
  const answer = await fetch(e.request);
  if (e.request.url.includes('/assets/')) (await caches.open('sang-spa-v19')).put(e.request, answer.clone());
  return answer;
})()));`;

test('it takes over from the Sang before it, plays from the first minute, and gives its space back', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Slipway');
  world.internet.edit(SANG, { path: (asked) => asked, text: (all) => (all.includes('clients.claim') ? BEFORE : all) });
  try {
    await asha.open('/robots.txt');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const film = await caches.open('sang-film:/media/a.mp4');
      await film.put('/__sang/c/0', new Response(new Uint8Array(1000)));
      await caches.open('sang-spa-v19');
      const files = await navigator.storage.getDirectory();
      await files.getDirectoryHandle('sang-prepared', { create: true });
    });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  } finally {
    world.internet.edit(SANG);
  }

  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  const left = () =>
    page.evaluate(async () => {
      const names: string[] = [];
      for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name);
      return [...(await caches.keys()), ...names].filter((name) => /^sang-/.test(name));
    });
  await expect.poll(left, { timeout: 20_000 }).toEqual([]);
  await asha.open('/');
  await settles(asha);
});

test('addresses people may have kept from the Sang before it still lead somewhere', async ({ person }) => {
  const asha = await person('asha');
  for (const [from, to] of [
    ['/saved', '/you/downloads'],
    ['/settings', '/you/settings'],
    ['/libraries', '/library'],
    ['/login?next=%2Frooms', '/'],
  ] as const) {
    await asha.open(from);
    await expect.poll(() => new URL(asha.page.url()).pathname).toBe(to);
  }
});
