// Films someone asks to have on their device: from the Library, a video's page, a playlist or the player.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { problemsOn } from '../kit/access.ts';
import { hasFilm, saved, settles } from '../kit/device.ts';
import { makeFilm } from '../kit/film.ts';
import { hold } from '../kit/picking.ts';
import { expect, test } from '../kit/test.ts';
import { choose, film, plays, second, wake } from '../kit/watching.ts';

/** A sheet that closes takes a step back in the history. Opening an address before that is cut off by it. */
const sheetGone = (page: Page) => expect.poll(() => page.evaluate(() => Boolean(history.state?.sangLayer))).toBe(false);

/** ⋮ of one thing, and what's chosen in it. */
async function pick(page: Page, name: string, what: string | RegExp) {
  await page
    .getByRole('main')
    .getByRole('button', { name: `More for ${name}` })
    .first()
    .click();
  await choose(page, what);
  await sheetGone(page);
}
const part = (page: Page, name: string) =>
  page
    .getByRole('main')
    .locator('section')
    .filter({ has: page.getByRole('heading', { name, exact: true }) });
const here = (page: Page) => part(page, 'On this device').getByRole('listitem');

test('a film from the Library is downloaded, and plays from Home without a connection [Q-333]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await hasFilm(asha, world, 'Harbour');
  await asha.open('/library?tab=videos');
  await settles(asha);
  await pick(page, 'Harbour', /^Download\b/);
  await expect(page.getByText('“Harbour” is on this device now')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('main').getByRole('img', { name: 'On this device' })).toBeVisible();
  await asha.open('/you/downloads');
  await expect(here(page)).toHaveCount(1);
  await expect(here(page)).toContainText(/Stays until you delete it · .* MB/);

  asha.line.set('cut');
  await page.goto('about:blank');
  await asha.open('/');
  await page.getByRole('link', { name: 'Harbour' }).click();
  await expect.poll(() => plays(page)).toBe(true);
  await expect.poll(() => second(page)).toBeGreaterThan(1);
});

test('an MKV that was only downloaded has its sound without a connection', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Harbour', 'MKV with AC-3');
  await asha.open(`/video/${key}`);
  await settles(asha);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('Plays without internet', { exact: true })).toBeVisible({ timeout: 15_000 });
  // What plays it is large, and comes with the first film that's downloaded.
  const kept = () =>
    page.evaluate(async () => {
      const found = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
      return found
        .flat()
        .map(({ url }) => url)
        .filter((url) => url.includes('mediabunny-')).length;
    });
  await expect.poll(kept).toBe(3);
  asha.line.set('cut');
  await page.goto('about:blank');
  await asha.open(`/watch/${key}`);
  await expect.poll(async () => (await film(page)).sound).toBeGreaterThan(0);
});

test('Home shows what’s here while Sang can’t be reached, and all of it with one tap', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('Plays without internet', { exact: true })).toBeVisible({ timeout: 15_000 });
  await settles(asha);

  asha.line.set('cut');
  await page.goto('about:blank');
  await asha.open('/');
  const says = page.getByText('Sang can’t be reached. These films are on this device, so they play anyway.');
  await expect(says).toBeVisible();
  await expect(page.getByRole('link', { name: 'Harbour' })).toBeVisible();

  // It asks for the rooms, and once they come for everything else that didn't.
  asha.line.set('open');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(says).toBeHidden();
  await expect(page.getByRole('main').getByRole('button', { name: 'New room' })).toBeVisible();
});

test('a playlist comes one film after another, stops, and carries on', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const films = [
    await hasFilm(asha, world, 'One'),
    await hasFilm(asha, world, 'Two'),
    await hasFilm(asha, world, 'Three'),
  ];
  const { id } = await asha.call(routes.playlists.create, { name: 'Evenings', keys: films.map(({ key }) => key) });
  // The first one hangs until it's asked for again.
  let hangs = true;
  world.films.trouble = ({ path }) =>
    hangs && path === films[0]?.path ? { kind: 'stops', after: 100_000 } : undefined;
  await asha.open(`/playlist/${id}`);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop downloading (3)' })).toBeVisible();
  await expect(page.getByText(/^3 films are coming, [\d.]+ MB$/)).toBeVisible();

  await asha.open('/you/downloads');
  const coming = part(page, 'Downloading').getByRole('listitem');
  await expect(coming).toHaveCount(3);
  await expect(coming.nth(0)).toContainText('One');
  await expect(coming.nth(1)).toContainText('Next in line');
  expect(await problemsOn(page)).toEqual([]);
  await coming
    .nth(0)
    .getByRole('button', { name: /^Pause/ })
    .click();
  await expect(here(page)).toHaveCount(2, { timeout: 15_000 });
  const stopped = part(page, 'Not finished').getByRole('listitem');
  await expect(stopped).toContainText('Paused');
  hangs = false;
  await stopped.getByRole('button', { name: 'Carry on' }).click();
  await expect(here(page)).toHaveCount(3, { timeout: 15_000 });
});

test('several picked in the Library are downloaded together, all but YouTube’s', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  for (const name of ['One', 'Two', 'Three']) await hasFilm(asha, world, name);
  const song = world.youtube.link(world.youtube.video('Lantern song', makeFilm('one minute')));
  await asha.call(routes.library.add, { links: [song] });
  await asha.open('/library?tab=videos');
  const list = page.getByRole('main');
  const picked = async (first: string, ...others: string[]) => {
    await hold(page, list.getByRole('listitem').filter({ hasText: first }));
    for (const name of others) await list.getByRole('button', { name }).click();
    await page.getByRole('toolbar').getByRole('button', { name: 'Download' }).click();
  };
  await picked('Lantern song');
  await expect(page.getByText('None of these can be downloaded. YouTube’s videos never can')).toBeVisible();
  await picked('One', 'Three', 'Lantern song');
  await expect(page.getByText(/^2 films are coming, [\d.]+ MB$/)).toBeVisible();
  await expect(list.getByRole('img', { name: 'On this device' })).toHaveCount(2, { timeout: 15_000 });
});

test('a film whose site says no stops, says why, and lets the others go on', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const no = await hasFilm(asha, world, 'Refused');
  await hasFilm(asha, world, 'Harbour');
  world.films.trouble = ({ path }) => (path === no.path ? { kind: 'refuses', status: 403 } : undefined);
  await asha.open('/library?tab=videos');
  await pick(page, 'Refused', /^Download\b/);
  await pick(page, 'Harbour', /^Download\b/);
  // Another page loaded in the same second would come before what was asked for on this one.
  await expect.poll(() => saved(page)).toHaveLength(2);
  await asha.open('/you/downloads');
  await expect(here(page)).toContainText('Harbour');
  await expect(part(page, 'Not finished')).toContainText('Its site says no for now');
  world.films.trouble = () => undefined;
  await part(page, 'Not finished').getByRole('button', { name: 'Try again' }).click();
  await expect(here(page)).toHaveCount(2, { timeout: 15_000 });

  await page.getByRole('button', { name: 'Delete all downloads' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete all' }).click();
  await expect(page.getByText('Nothing downloaded yet')).toBeVisible();
  await expect.poll(() => saved(page)).toEqual([]);
});

test('a film downloaded from the player still plays when it has left Sang', async ({ world, person }) => {
  const [asha, ravi] = [await person('asha'), await person('ravi')];
  const { page } = asha;
  const { key } = await hasFilm(ravi, world, 'Harbour');
  await ravi.call(routes.library.change, { key, visibility: 'public' });
  await asha.open(`/watch/${key}`);
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: /^More/ }).first().click();
  await choose(page, /^(Download|Keep on this device)/);
  await sheetGone(page);
  await asha.open('/you/downloads');
  await expect(here(page)).toContainText('Stays until you delete it', { timeout: 15_000 });

  // Whoever plays a video has it in their Library, so it's gone when it has left both.
  for (const one of [ravi, asha]) await one.call(routes.library.remove, { keys: [key] });
  await asha.open(`/video/${key}`);
  await expect(page.getByRole('heading', { name: 'There’s no video here' })).toBeVisible();
  await asha.open('/you/downloads');
  await page.getByRole('link', { name: 'Harbour' }).click();
  await expect.poll(() => plays(page)).toBe(true);
});

test('YouTube’s videos aren’t offered for download [Q-335]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const song = world.youtube.link(world.youtube.video('Lantern song', makeFilm('one minute')));
  const { videos } = await asha.call(routes.library.add, { links: [song] });
  await asha.open('/library?tab=videos');
  await page.getByRole('main').getByRole('button', { name: 'More for Lantern song' }).first().click();
  const lines = page.getByRole('menuitem').or(page.getByRole('dialog').getByRole('button'));
  await expect(lines.filter({ hasText: 'Watch in a room' })).toBeVisible();
  await expect(lines.filter({ hasText: 'Download' })).toHaveCount(0);
  await asha.open(`/video/${videos[0]?.key}`);
  await expect(page.getByRole('heading', { name: 'Lantern song' }).first()).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Download/ })).toHaveCount(0);
});

test('a downloaded film becomes a file outside Sang, byte for byte', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('Plays without internet', { exact: true })).toBeVisible({ timeout: 15_000 });
  const coming = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export file/ }).click();
  const file = await coming;
  expect(file.suggestedFilename()).toBe('Harbour.mp4');
  expect(Buffer.compare(await readFile(await file.path()), await readFile(makeFilm('one minute').file))).toBe(0);
});

test('people who share a device each see their own, and can take theirs along when they sign out', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha', { signedOut: true }), await person('ravi', { signedOut: true })];
  const { page } = asha;
  for (const one of [asha, ravi]) await one.signUp();
  await asha.call(routes.auth.signIn, { username: asha.name, password: asha.password });
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('Plays without internet', { exact: true })).toBeVisible({ timeout: 15_000 });

  const signOut = async (how: string) => {
    await asha.open('/you');
    await page.getByRole('button', { name: 'Sign out' }).click();
    const sheet = page.getByRole('dialog', { name: 'Sign out?' });
    await expect(sheet).toContainText('1 video');
    await sheet.getByRole('button', { name: how, exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  };
  const signIn = async (name: string) => {
    await page.getByRole('textbox', { name: 'Username' }).fill(name);
    await page.getByRole('textbox', { name: 'Password' }).fill(asha.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeAttached();
  };
  await signOut('Sign out');
  await signIn(ravi.name);
  await asha.open('/you/downloads');
  await expect(page.getByText('Nothing downloaded yet')).toBeVisible();
  await expect(page.getByText(/^Other accounts on this device: .*MB$/)).toBeVisible();
  await expect(page.getByText('Harbour')).toHaveCount(0);

  await asha.open('/you');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(asha.name);
  await asha.open('/you/downloads');
  await expect(here(page)).toContainText('Harbour');
  await signOut('Sign out and delete them');
  await expect.poll(() => saved(page)).toEqual([]);
});
