// Films Sang keeps itself: they play when their link doesn't.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { ownFilm } from '../kit/film.ts';
import { expect, test, type World } from '../kit/test.ts';
import { second } from '../kit/watching.ts';

const { kept, library, playlists, storage } = routes;

/** A film of theirs, at an address no other test has. */
const filmOf = (world: World, name: string) =>
  world.films.add(`${name}/harbour.mp4`, ownFilm('one minute', test.info().outputPath(`${name}.mp4`)));
/** Its site stops sending it. */
function linkDies(world: World, link: string) {
  const { pathname } = new URL(link);
  const before = world.films.trouble;
  world.films.trouble = (asked) => (asked.path === pathname ? { kind: 'refuses', status: 404 } : before(asked));
}
const row = (page: Page) => page.getByText('In Sang', { exact: true }).locator('xpath=ancestor::*[.//button][1]');

test('kept in Sang with one tap, a film plays for a whole room when its link is dead [Q-186, Q-176]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha'), await person('ravi')];
  const link = filmOf(world, asha.name);
  const { videos } = await asha.call(library.add, { links: [link] });
  const key = videos[0]?.key ?? '';
  const { id } = await asha.makeRoom();
  const { page } = asha;
  await asha.open(`/video/${key}`);
  await expect(row(page)).toContainText('Sang’s own copy, so it plays even if the link stops');
  await page.getByRole('button', { name: 'Keep a copy' }).click();
  await expect(row(page)).toContainText('deleted by itself in 24 hours');

  linkDies(world, link);
  await page.getByRole('button', { name: 'Watch in a room' }).click();
  // By its address: another test's public room can have the same name.
  await page.getByRole('dialog').locator(`a[href^="/r/${id}"]`).click();
  await ravi.open(`/r/${id}`);
  for (const who of [asha, ravi]) await expect.poll(() => second(who.page), { timeout: 15_000 }).toBeGreaterThan(1);

  await asha.open(`/video/${key}`);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Keep a copy' })).toBeVisible();
});

test('a link that opens only once: the copy comes from that one opening [Q-180]', async ({ world, person }) => {
  const asha = await person('asha');
  const link = filmOf(world, asha.name);
  const { pathname } = new URL(link);
  const before = world.films.trouble;
  let asked = 0;
  world.films.trouble = (it) => {
    if (it.path !== pathname) return before(it);
    return asked++ ? { kind: 'refuses', status: 410 } : { kind: 'whole' };
  };
  const { page } = asha;
  await asha.open('/');
  await page.getByRole('button', { name: 'Add a link' }).first().click();
  await page.getByRole('textbox', { name: /^A link/ }).fill(link);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('This link may open only once')).toBeVisible();
  await page.getByRole('button', { name: 'Keep a copy in Sang' }).click();
  await expect.poll(() => second(page), { timeout: 15_000 }).toBeGreaterThan(1);
});

test('a film that doesn’t play goes on for the room from a copy that anyone there asks for [Q-183, Q-185, Q-190]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha'), await person('ravi')];
  const link = filmOf(world, asha.name);
  const { videos } = await asha.call(library.add, { links: [link] });
  const { id } = await asha.makeRoom();
  // As sites do that want their films watched on their own pages only.
  const { pathname } = new URL(link);
  const before = world.films.trouble;
  world.films.trouble = (it) => (it.path === pathname && it.page ? { kind: 'refuses', status: 403 } : before(it));
  await asha.open(`/video/${videos[0]?.key}`);
  await asha.page.getByRole('button', { name: 'Watch in a room' }).click();
  await asha.page.getByRole('dialog').locator(`a[href^="/r/${id}"]`).click();
  await ravi.open(`/r/${id}`);
  await ravi.page.getByRole('button', { name: 'Keep a copy in Sang' }).click();
  for (const who of [asha, ravi]) await expect.poll(() => second(who.page), { timeout: 15_000 }).toBeGreaterThan(1);
});

test('all films of a playlist are kept with one tap', async ({ world, person }) => {
  const asha = await person('asha');
  const links = ['one', 'two'].map((n) => filmOf(world, `${asha.name}-${n}`));
  const keys = (await asha.call(library.add, { links })).videos.map((video) => video.key);
  const { id } = await asha.call(playlists.create, { name: 'By the sea', keys });
  const { page } = asha;
  await asha.open(`/playlist/${id}`);
  await page.getByRole('button', { name: 'More for By the sea' }).click();
  const action = { name: /^Keep copies in Sang/ };
  await page.getByRole('menuitem', action).or(page.getByRole('dialog').getByRole('button', action)).click();
  await expect(page.getByText('Sang has all 2, or is getting them')).toBeVisible();
  for (const key of keys) await expect.poll(async () => (await asha.call(kept.get, { key })).state).toBe('ready');
});

test('goes on by itself when the address of a kept film has ended', async ({ world, person }) => {
  const asha = await person('asha');
  const { videos } = await asha.call(library.add, { links: [filmOf(world, asha.name)] });
  const key = videos[0]?.key ?? '';
  await asha.call(kept.keep, { key });
  await expect.poll(async () => (await asha.call(kept.get, { key })).state).toBe('ready');
  // Whatever it was given first has ended, until its page asks for another.
  let hasEnded = true;
  asha.page.on('request', (request) => {
    if (new URL(request.url()).pathname === `/api/films/${key}/address`) hasEnded = false;
  });
  await asha.context.route('**/media/**', (route) =>
    hasEnded ? route.fulfill({ status: 410, body: 'This address has ended' }) : route.continue(),
  );
  await asha.open(`/watch/${key}`);
  await expect.poll(() => second(asha.page), { timeout: 15_000 }).toBeGreaterThan(1);
  expect(hasEnded).toBe(false);
});

test('the admin sees what the copies take, keeps one for good, and deletes one with its film [Q-228, Q-230]', async ({
  world,
  person,
  isMobile,
}) => {
  const [asha, ravi] = [await person('asha', { role: 'admin' }), await person('ravi')];
  for (const name of ['one', 'two']) {
    const { videos } = await ravi.call(library.add, {
      links: [filmOf(world, `${ravi.name}-${name}`)],
      visibility: name === 'one' ? 'public' : 'private',
    });
    const key = videos[0]?.key ?? '';
    await ravi.call(kept.keep, { key });
    await expect.poll(async () => (await ravi.call(kept.get, { key })).state).toBe('ready');
  }
  const { page } = asha;
  // On a laptop it's in the menu beside every page, for the admin alone. On a phone it's on You.
  for (const who of [ravi, asha]) {
    await who.open(isMobile ? '/you' : '/');
    await expect(who.page.getByRole('link', { name: 'Downloads' })).toBeVisible();
    await expect(who.page.getByRole('link', { name: /^Storage/ })).toHaveCount(who === asha ? 1 : 0);
  }
  await page.getByRole('link', { name: /^Storage/ }).click();
  // Other tests' films share the server.
  await page.getByRole('combobox', { name: 'Added by' }).selectOption(ravi.name);
  await expect(page.getByText('Goes in 24 hours')).toHaveCount(2);
  const choose = async (name: string | RegExp, what: string) => {
    // The one before fades out, and has the same things in it.
    await expect(page.getByRole('menu').or(page.getByRole('dialog'))).toHaveCount(0);
    await page.getByRole('button', { name }).click();
    const action = { name: new RegExp(`^${what}`) };
    await page.getByRole('menuitem', action).or(page.getByRole('dialog').getByRole('button', action)).click();
  };
  await choose('More for harbour', 'Keep for good');
  await expect(page.getByText('Kept for good')).toBeVisible();

  // Someone's private film: whose it is, and not which.
  const hidden = `Private to ${ravi.name}`;
  await expect(page.getByText(hidden)).toBeVisible();
  await choose(`More for ${hidden}`, 'Delete the film');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(hidden)).toHaveCount(0);
  expect((await ravi.call(library.videos, { in: 'mine' })).videos).toHaveLength(1);
  expect((await asha.call(storage.look, { by: ravi.name })).films).toMatchObject([{ keep: 'forever' }]);
});

test('the admin picks how small a film gets, and whether the large one stays', async ({ world, person }) => {
  const asha = await person('asha', { role: 'admin' });
  const { videos } = await asha.call(library.add, { links: [filmOf(world, `${asha.name}-large`)] });
  const key = videos[0]?.key ?? '';
  await asha.call(kept.keep, { key });
  await expect.poll(async () => (await asha.call(kept.get, { key })).state).toBe('ready');
  // There is no converter here: apps/server/test/shrink.test.ts has what comes of it.
  await asha.context.route('**/api/admin/storage?*', async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    await route.fulfill({
      response: answer,
      json: { ...body, films: body.films.map((film: object) => ({ ...film, canShrink: true })) },
    });
  });
  const small = { height: 720, everywhere: false };
  const asked: unknown[] = [];
  await asha.context.route('**/api/admin/storage/*/smaller', (route) => {
    if (route.request().method() === 'POST') {
      asked.push(route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    }
    const ways = [
      { to: small, seconds: 8640 },
      { to: { height: 1080, everywhere: false }, seconds: 18_000 },
      { to: { height: 480, everywhere: false }, seconds: 5760 },
      { to: { height: 720, everywhere: true }, seconds: 6480 },
      { to: { most: 2e9 }, seconds: 12_960 },
    ];
    return route.fulfill({ json: { bytes: 4.2e9, ways, left: 14_400, both: true } });
  });
  const { page } = asha;
  await asha.open('/admin/storage');
  await page.getByRole('combobox', { name: 'Added by' }).selectOption(asha.name);
  // Other tests keep films of this name too, and they go once the choice is made.
  const more = page.getByRole('button', { name: 'More for harbour' });
  await expect(more).toHaveCount(1);
  const open = async () => {
    await expect(page.getByRole('menu').or(page.getByRole('dialog'))).toHaveCount(0);
    await more.click();
    const action = { name: /^Shrink/ };
    await page.getByRole('menuitem', action).or(page.getByRole('dialog').getByRole('button', action)).click();
  };
  await open();
  const sheet = page.getByRole('dialog', { name: /^Shrink harbour/ });
  // What needs more than the month has left isn't offered.
  await expect(sheet.getByRole('radio')).toHaveCount(4);
  await sheet.getByRole('button', { name: 'Replace it' }).click();
  await expect(sheet).toHaveCount(0);
  await open();
  await sheet.getByText('Fit in 2 GB').click();
  await sheet.getByRole('button', { name: 'Keep both' }).click();
  await expect(sheet).toHaveCount(0);
  expect(asked).toEqual([
    { to: small, both: false },
    { to: { most: 2e9 }, both: true },
  ]);
  await asha.context.unrouteAll({ behavior: 'ignoreErrors' });
});
