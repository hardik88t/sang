// What stays on a person's own device: the app, and the films they watched or downloaded.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { SANG } from '../kit/beta.ts';
import { deploy, NEWER } from '../kit/deploy.ts';
import { type FilmName, makeFilm } from '../kit/film.ts';
import { GOOD } from '../kit/line.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import { film, plays, second, wake } from '../kit/watching.ts';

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

async function hasFilm(who: Person, world: World, name: string, which: FilmName = 'one minute') {
  const { file, box = 'mp4' } = makeFilm(which);
  const link = world.films.add(`${who.name}/${name}.${box}`, file, box === 'mkv' ? 'video/x-matroska' : 'video/mp4');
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

test('a film no browser plays by itself has its sound without a connection too', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Ferry', 'MKV with AC-3');
  const heard = async () => (await film(page)).sound;
  await asha.open('/library');
  await settles(asha);
  await asha.open(`/watch/${key}`);
  await expect.poll(heard).toBeGreaterThan(0);
  await expect.poll(() => isWhole(page), { timeout: 20_000 }).toBe(true);

  asha.line.set('cut');
  await page.goto('about:blank');
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  await expect.poll(heard).toBeGreaterThan(0);
  const before = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(before + 1);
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
    await expect(page.getByText(asha.name).filter({ visible: true }).first()).toBeVisible();
    expect(Date.now() - began).toBeLessThan(4000);
  });

test.describe('after a deploy', () => {
  let undo: () => void = () => {};
  test.afterEach(() => undo());

  /** Someone who has all of the Sang from before. */
  async function hadTheOld(person: (name: string) => Promise<Person>, world: World) {
    const asha = await person('asha');
    await asha.open('/');
    await settles(asha);
    await expect(asha.page.locator(NEWER)).toHaveCount(0);
    undo = deploy(world.internet);
    return asha;
  }
  const isReady = (page: Page) => page.getByText('A new version of Sang is ready');
  const isMade = (page: Page) => expect(page.getByRole('button', { name: 'New room' })).toBeVisible();

  test('the new Sang opens at once, and says nothing of it', async ({ world, person }) => {
    const asha = await hadTheOld(person, world);
    const { page } = asha;
    await asha.open('/');
    await expect(page.locator(NEWER)).toHaveCount(1);
    await isMade(page);
    // It's kept whole as well, and takes over by itself.
    const build = () =>
      page.evaluate(async () => {
        const found = await navigator.serviceWorker.getRegistration();
        return found?.waiting || found?.installing ? 'on its way' : (await caches.keys()).join();
      });
    await expect.poll(build, { timeout: 15_000 }).toContain('sang:shell:abcabcabcabc');
    await expect(isReady(page)).toBeHidden();
  });

  test('over a slow connection the kept Sang opens first, and says that there’s a new one', async ({
    world,
    person,
  }) => {
    const { page, line } = await hadTheOld(person, world);
    line.shape = { up: { delay: 400, jitter: 0 }, down: { delay: 400, jitter: 0 } };
    await page.reload();
    await isMade(page);
    await expect(page.locator(NEWER)).toHaveCount(0);
    line.shape = GOOD;
    await expect(isReady(page)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.locator(NEWER)).toHaveCount(1);
    await isMade(page);
  });

  test('while the server is down the kept Sang opens', async ({ world, person }) => {
    const { page } = await hadTheOld(person, world);
    undo();
    undo = () => world.internet.down(SANG, false);
    world.internet.down(SANG, true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeAttached();
    await expect(page.locator(NEWER)).toHaveCount(0);
  });
});

const heavy = 'two heavy minutes';

test('a film goes on when its site hangs up, goes silent or is slow to answer', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key, path } = await hasFilm(asha, world, 'Lighthouse', heavy);
  await asha.open('/library');
  await settles(asha);
  let n = 0;
  world.films.trouble = (asked) => {
    if (asked.path !== path) return undefined;
    n++;
    if (n === 1) return { kind: 'breaks', after: 3_000_000 };
    return n === 2 ? { kind: 'stops', after: 5_000_000 } : undefined;
  };
  await asha.open(`/watch/${key}`);
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await expect.poll(() => isWhole(page), { timeout: 25_000 }).toBe(true);
  expect(n).toBe(3);
  await expect.poll(() => plays(page)).toBe(true);
  world.films.trouble = () => undefined;
});

test('a jump to what isn’t here plays at once, and is saved', async ({ world, person }) => {
  const asha = await person('asha', {
    line: { up: { delay: 40, jitter: 0 }, down: { delay: 40, jitter: 0, kbps: 40_000 } },
  });
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Orchard', heavy);
  await asha.open('/library');
  await settles(asha);
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  await wake(page);
  const line = page.getByRole('slider', { name: 'Place in the film' });
  await line.focus();
  await page.keyboard.press('PageUp');
  await expect.poll(() => second(page)).toBeGreaterThan(60);
  const at = await second(page);
  await expect.poll(() => second(page), { timeout: 5000 }).toBeGreaterThan(at + 1);
});

test('a device with no space left still plays the whole film [Q-446]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key, path } = await hasFilm(asha, world, 'Meadow', heavy);
  await asha.open('/library');
  await settles(asha);
  const cdp = await asha.context.newCDPSession(page);
  const { usage } = await page.evaluate(() => navigator.storage.estimate());
  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(page.url()).origin,
    quotaSize: (usage ?? 0) + 9_000_000,
  });
  await asha.open(`/watch/${key}`);
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await wake(page);
  await page.getByRole('slider', { name: 'Place in the film' }).focus();
  for (const [key, by] of [
    ['PageUp', 60],
    ['PageDown', -60],
    ['ArrowRight', 5],
  ] as const) {
    const to = (await second(page)) + by;
    await page.keyboard.press(key);
    // It moves on from there.
    await expect.poll(async () => Math.abs((await second(page)) - to - 1)).toBeLessThan(1);
    await expect.poll(() => plays(page)).toBe(true);
  }
  expect(await isWhole(page)).toBe(false);
  expect(world.films.asked.filter((one) => one.path === path && one.to === null).length).toBeLessThan(12);
});
