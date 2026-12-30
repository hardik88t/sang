// What stays on a person's own device: the app, and the films they watched or downloaded.
import type { Page } from '@playwright/test';
import { SANG } from '../kit/beta.ts';
import { deploy, NEWER } from '../kit/deploy.ts';
import { hasFilm, isWhole, settles } from '../kit/device.ts';
import { GOOD, SLOW_4G } from '../kit/line.ts';
import { whileTidying } from '../kit/memory.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import { film, plays, second, wake } from '../kit/watching.ts';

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
  expect(world.films.asked.filter((one) => one.page && one.path === path && one.to === null)).toHaveLength(1);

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

test('a film that is whole here starts soon while Sang hangs', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Breakwater');
  await asha.open('/library');
  await settles(asha);
  await asha.open(`/watch/${key}`);
  await expect.poll(() => isWhole(page), { timeout: 20_000 }).toBe(true);

  // No connection is refused, and nothing is ever answered: a browser gives up after a minute or more.
  asha.line.set('silent');
  await page.goto('about:blank');
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  const from = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(from + 1);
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

test('someone’s first film has a slow connection to itself, and the app is kept after it', async ({
  world,
  person,
}) => {
  const asha = await person('asha', { line: SLOW_4G });
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Lantern');
  const kept = () =>
    page.evaluate(async () => {
      const shelves = await Promise.all((await caches.keys()).map((name) => caches.open(name)));
      return (await Promise.all(shelves.map((one) => one.keys()))).flat().map(({ url }) => new URL(url).pathname);
    });
  // Only the whole app has it, no page asks for it.
  const hasApp = async () => (await kept()).includes('/icons/icon-512.png');
  const hadApp: boolean[] = [];
  await page.exposeFunction('playsThrough', async () => void hadApp.push(await hasApp()));
  await page.addInitScript(() =>
    document.addEventListener('canplaythrough', () => (window as unknown as { playsThrough(): void }).playsThrough(), {
      capture: true,
      once: true,
    }),
  );
  await asha.open(`/watch/${key}`);
  await expect.poll(() => hadApp, { timeout: 15_000 }).toEqual([false]);
  asha.line.shape = GOOD;
  await settles(asha);
  expect(await hasApp()).toBe(true);
  // Clearing voices takes as much as half of the rest. It comes with the first call.
  expect((await kept()).filter((path) => path.includes('rnnoise'))).toEqual([]);
});

test('a browser that keeps nothing plays a film from its site at once', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  const { key, path } = await hasFilm(asha, world, 'Lagoon');
  const known = page.waitForResponse(/\/open$/).then(() => Date.now());
  const asked = page.waitForRequest(`**${path}`).then(() => Date.now());
  await asha.open(`/watch/${key}`);
  expect((await asked) - (await known)).toBeLessThan(1500);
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
    line.shape = { up: { delay: 700, jitter: 0 }, down: { delay: 700, jitter: 0 } };
    await page.reload();
    await isMade(page);
    await expect(page.locator(NEWER)).toHaveCount(0);
    line.shape = GOOD;
    await expect(isReady(page)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.locator(NEWER)).toHaveCount(1);
    await isMade(page);
  });

  test('who opened the kept Sang goes into a room with the new one, and is asked nothing', async ({
    world,
    person,
  }) => {
    const asha = await hadTheOld(person, world);
    const { page, line } = asha;
    const { id } = await asha.makeRoom('Late show');
    line.shape = { up: { delay: 700, jitter: 0 }, down: { delay: 700, jitter: 0 } };
    await page.reload();
    await expect(page.locator(NEWER)).toHaveCount(0);
    line.shape = GOOD;
    await expect(isReady(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(NEWER)).toHaveCount(0);
    await page
      .getByRole('main')
      .getByRole('link', { name: /Late show/ })
      .first()
      .click();
    await expect(page.locator(NEWER)).toHaveCount(1);
    await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
    await expect(page.getByRole('textbox', { name: 'Chat message' })).toBeVisible();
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
});

test('a film comes whole also when the browser tidies its memory all the time', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Windmill', heavy);
  await asha.open('/library');
  await settles(asha);
  await asha.open(`/watch/${key}`);
  await expect.poll(() => page.workers().length).toBe(1);
  await whileTidying(page, () => expect.poll(() => isWhole(page), { timeout: 20_000 }).toBe(true));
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
  expect(world.films.asked.filter((one) => one.page && one.path === path && one.to === null).length).toBeLessThan(12);
});
