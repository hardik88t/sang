// The app comes in parts, each fetched when it's needed. Sometimes one can't be had.
import type { Page } from '@playwright/test';
import { SANG } from '../kit/beta.ts';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { expect, test } from '../kit/test.ts';
import { openAdd, plays, putOn } from '../kit/watching.ts';

/** In a room, which goes on in its corner while they look at other pages. */
async function inRoomInCorner(who: Person) {
  await who.open(`/r/${(await who.makeRoom('Slow evening')).id}`);
  await who.page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  await expect(corner(who.page)).toBeVisible();
  await expect(title(who.page, 'Home')).toBeAttached();
}
const corner = (page: Page) => page.getByRole('region', { name: /Slow evening/ });
const to = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).filter({ visible: true }).first().click();
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

// For a browser that kept none of Sang: with all of it on the device, pages and menus open without a connection too.

test('without a connection a page says so, the room stays, and the page comes with the connection', async ({
  person,
}) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  await inRoomInCorner(asha);
  asha.line.set('cut');
  await to(page, 'Rooms');
  await expect(page.getByText('Sang can’t be reached. Check your connection')).toBeVisible();
  await expect(corner(page)).toBeVisible();
  asha.line.set('open');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(title(page, 'Rooms')).toBeVisible();
  await expect(corner(page)).toBeVisible();
});

test('without a connection a menu says why it stays closed, and opens the next time', async ({ person }) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  await asha.makeRoom('Slow evening');
  await asha.open('/rooms');
  const more = page.getByRole('button', { name: 'More for Slow evening' });
  await expect(more).toBeVisible();
  const said = page.getByRole('region', { name: 'Notifications' });
  await expect(said).toBeAttached();
  asha.line.set('cut');
  await more.click();
  await expect(said.getByText('Sang can’t be reached. Check your connection')).toBeVisible();
  await expect(title(page, 'Rooms')).toBeVisible();
  asha.line.set('open');
  await more.click();
  await expect(page.getByRole('menuitem').or(page.getByRole('dialog').getByRole('button')).first()).toBeVisible();
});

test.describe('once a newer Sang has taken its place', () => {
  /** As after a deploy, for a browser that kept none of them: the parts this page knows of are gone, until the page
      itself is loaded again. */
  async function replace(page: Page) {
    let old = true;
    page.on('request', (request) => {
      if (request.isNavigationRequest()) old = false;
    });
    await page.route(`https://${SANG}/assets/**`, (route) => (old ? route.fulfill({ status: 404 }) : route.fallback()));
  }

  test('a page loads itself again when nothing is lost by it', async ({ person }) => {
    const asha = await person('asha', { keeps: false });
    const { page } = asha;
    await asha.open('/');
    await expect(title(page, 'Home')).toBeAttached();
    await replace(page);
    const loaded = page.waitForEvent('load');
    await to(page, 'Rooms');
    await loaded;
    await expect(title(page, 'Rooms')).toBeVisible();
  });

  test('a page leaves it to someone who is in a room', async ({ person }) => {
    const asha = await person('asha', { keeps: false });
    const { page } = asha;
    await inRoomInCorner(asha);
    await replace(page);
    await to(page, 'Rooms');
    await expect(title(page, 'There’s a new Sang')).toBeVisible();
    await expect(corner(page)).toBeVisible();
    await page.getByRole('button', { name: 'Load again' }).click();
    await expect(title(page, 'Rooms')).toBeVisible();
  });

  test('a film whose sound needs a part that is gone plays, and says why it has none', async ({ world, person }) => {
    const asha = await person('asha', { keeps: false });
    const { page } = asha;
    await asha.open(`/r/${(await asha.makeRoom()).id}`);
    await putOn(asha, world.films.add('Harbour.mp4', makeFilm('one minute').file));
    await expect.poll(() => plays(page)).toBe(true);
    await openAdd(page);
    await expect(page.getByRole('searchbox')).toBeVisible();
    await replace(page);
    await putOn(asha, world.films.add('Ferry.mkv', makeFilm('MKV with AC-3').file, 'video/x-matroska'));
    await expect(page.getByText('This film’s sound or picture can’t play yet. There’s a new Sang.')).toBeVisible();
    await expect.poll(() => plays(page)).toBe(true);
  });
});

test('right after an update, when a server doesn’t have the page’s files yet, it opens by itself soon after', async ({
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  let missing = 2;
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) =>
    route.request().method() === 'GET' && missing-- > 0 ? route.fulfill({ status: 404 }) : route.fallback(),
  );
  await page.goto(`https://${SANG}/`);
  await expect(title(page, 'Home')).toBeAttached();
  expect(missing).toBeLessThan(0);
});

test('a part that is gone is never answered with a page, which a browser would keep in its place [Q-457]', async ({
  person,
}) => {
  const asha = await person('asha');
  const answer = await asha.context.request.get(`https://${SANG}/assets/Home-from-before.js`);
  expect(answer.status()).toBe(404);
  expect(answer.headers()['cache-control']).toBe('no-store');
  const page = await asha.context.request.get(`https://${SANG}/an/address/of/a/page`);
  expect(page.status()).toBe(200);
  expect(page.headers()['content-type']).toContain('text/html');
});
