// What stays on a person's own device: the app, and the films they watched or downloaded.
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { routes } from '@sang/protocol';
import { type FilmName, makeFilm } from './film.ts';
import type { Person } from './person.ts';
import type { World } from './test.ts';

/** What this device wrote down about its films: how many bytes of each are here, and of how many. */
export const saved = (page: Page) =>
  page.evaluate(async () => {
    // Opened by a test first, it would be an empty one.
    if (!(await indexedDB.databases()).some(({ name }) => name === 'sang-films')) return [];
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
export const isWhole = async (page: Page) => {
  const [film] = await saved(page);
  return Boolean(film?.size) && film?.here === film?.size;
};

/** The app and who they are is on their device: from now on Sang opens without a connection. */
export async function settles({ page, name }: Pick<Person, 'page' | 'name'>) {
  const isHere = () =>
    page.evaluate(async (name) => {
      const shell = (await caches.keys()).find((name) => name.startsWith('sang:shell:'));
      const page = shell && (await (await caches.open(shell)).match('/'));
      const me = await (await caches.match('/api/me'))?.json();
      return Boolean(navigator.serviceWorker.controller && page) && me?.viewer?.username === name;
    }, name);
  await expect.poll(isHere).toBe(true);
}

export async function hasFilm(who: Person, world: World, name: string, which: FilmName = 'one minute') {
  const { file, box = 'mp4' } = makeFilm(which);
  const link = world.films.add(`${who.name}/${name}.${box}`, file, box === 'mkv' ? 'video/x-matroska' : 'video/mp4');
  const { videos } = await who.call(routes.library.add, { links: [link] });
  return { key: videos[0]?.key ?? '', path: new URL(link).pathname };
}
