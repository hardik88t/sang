// What stays on a person's own device: the app, and the films they watched or downloaded.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import { plays, second, wake } from '../kit/watching.ts';

/** What this device wrote down about its films: how many bytes of each are here, and of how many. */
const saved = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sang-films');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!db.objectStoreNames.contains('films')) return [];
    const all = db.transaction('films').objectStore('films').getAll();
    const rows = await new Promise<{ size: number; have: [number, number][] }[]>((resolve) => {
      all.onsuccess = () => resolve(all.result);
    });
    db.close();
    return rows.map(({ size, have }) => ({ size, here: have.reduce((sum, [from, to]) => sum + to - from, 0) }));
  });
const isWhole = async (page: Page) => {
  const [film] = await saved(page);
  return Boolean(film?.size) && film?.here === film?.size;
};

/** The app and who they are is on their device: from now on Sang opens without a connection. */
async function settles({ page }: Person) {
  const isHere = () =>
    page.evaluate(async () => {
      const shell = (await caches.keys()).find((name) => name.startsWith('sang:shell:'));
      const page = shell && (await (await caches.open(shell)).match('/'));
      return Boolean(navigator.serviceWorker.controller && page && (await caches.match('/api/me')));
    });
  await expect.poll(isHere).toBe(true);
}

async function hasFilm(who: Person, world: World, name: string, film: Parameters<typeof makeFilm>[0] = 'one minute') {
  const link = world.films.add(`${who.name}/${name}.mp4`, makeFilm(film).file);
  const { videos } = await who.call(routes.library.add, { links: [link] });
  return { key: videos[0]?.key ?? '', path: new URL(link).pathname };
}

test('a film that was watched plays again with no connection, from any place in it', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key, path } = await hasFilm(asha, world, 'Harbour');
  await asha.open('/library');
  await settles(asha);
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  await expect.poll(() => isWhole(page), { timeout: 20_000 }).toBe(true);
  // Saved while it played, and fetched once.
  expect(world.films.asked.filter((one) => one.path === path && one.to === null)).toHaveLength(1);

  asha.line.set('cut');
  await page.goto('about:blank');
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  const from = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(from + 1);
  await wake(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => second(page)).toBeGreaterThan(from + 20);
  await expect.poll(() => plays(page)).toBe(true);
});

for (const state of ['cut', 'silent'] as const)
  test(`opens after one visit with a connection that is ${state}`, async ({ person }) => {
    const asha = await person('asha');
    const { page } = asha;
    await asha.open('/');
    await settles(asha);
    asha.line.set(state);
    await page.goto('about:blank');
    const began = Date.now();
    await asha.open('/you');
    await expect(page.getByText(asha.name).first()).toBeVisible();
    expect(Date.now() - began).toBeLessThan(4000);
  });
