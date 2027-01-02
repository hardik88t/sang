// What waits in a room: how it gets there, and what is seen of it.

import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { expect, test } from '../kit/test.ts';
import { choose, plays, pressLine, putOn, wake } from '../kit/watching.ts';

test('a pasted Drive folder opens in the order of its episodes, and its films wait with their pictures and lengths [Q-378]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  const folder = world.drive.folder(`Tide films ${asha.name}`);
  for (const name of ['Tide 10.mp4', 'Tide 2.mp4', 'Tide 1.mp4'])
    world.drive.film(name, makeFilm('one minute'), folder);
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await page.getByRole('button', { name: 'Paste a link' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await expect(sheet.getByRole('searchbox')).toBeFocused();
  await page.keyboard.insertText(world.drive.link(folder));
  await expect(sheet.getByRole('button', { name: 'Play it now' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'See what’s in it' }).click();
  await expect(sheet.getByRole('listitem')).toHaveText([/Tide 1\b/, /Tide 2\b/, /Tide 10/]);
  await expect(sheet.getByRole('combobox', { name: 'From' })).toHaveValue(/./);
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await expect.poll(() => plays(page)).toBe(true);

  await wake(page);
  await page.getByRole('main').getByRole('button', { name: 'Queue, 2 waiting' }).first().click();
  const rows = page.getByRole('list', { name: 'Queue', exact: true }).getByRole('listitem');
  await expect(rows).toHaveText([/Tide 1Playing now/, /Tide 2Added/, /Tide 10Added/]);
  for (const row of await rows.all()) {
    await expect(row).toContainText('1:00');
    await expect(row.locator('img')).toBeVisible();
  }

  // All of it is kept as a playlist, from the film that's on.
  const pick = async (name: string) => {
    await page.getByRole('button', { name: 'More for the queue' }).click();
    await page.getByRole('menuitem', { name }).or(page.getByRole('button', { name })).click();
  };
  await pick('Save as a playlist');
  await page.getByRole('dialog', { name: 'Save to playlist' }).getByRole('button', { name: 'New playlist' }).click();
  const make = page.getByRole('dialog', { name: 'New playlist' });
  await expect(make).toContainText('With 3 videos');
  await make.getByRole('textbox', { name: 'Name' }).fill('Tides');
  await make.getByRole('button', { name: 'Make playlist' }).click();
  await expect(page.getByText('Saved to Tides')).toBeVisible();

  // One picked further on is on now, and the list stays as it was. So it does on the way back.
  const on = async (titles: RegExp[]) => {
    await expect(rows).toHaveText(titles);
    await expect.poll(() => plays(page)).toBe(true);
  };
  await rows.nth(2).getByRole('button').first().click();
  await on([/Tide 1Added/, /Tide 2Added/, /Tide 10Playing now/]);
  await rows.nth(0).getByRole('button').first().click();
  await on([/Tide 1Playing now/, /Tide 2Added/, /Tide 10Added/]);

  // Nothing waits any more, and the folder goes on after this one.
  await pick('Empty the queue');
  await wake(page);
  await pressLine(page, 0.97);
  await expect(page.getByRole('status').filter({ hasText: 'Next: Tide 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Play it' }).click();
  await expect(rows.filter({ hasText: 'Playing now' })).toContainText('Tide 2');
  await expect.poll(() => plays(page)).toBe(true);

  // The first one was watched to its end, and says so where the next film is picked.
  await page.getByRole('button', { name: 'Add videos' }).click();
  await expect(sheet.getByRole('listitem').filter({ hasText: 'Tide 1' }).filter({ hasText: 'Watched' })).toHaveCount(1);
});

test('while a pasted folder is on its way, “Play all” isn’t there for the videos from before', async ({
  world,
  person,
}) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  await asha.call(routes.library.add, { links: [world.films.add('Oldboat.mp4', makeFilm('one minute').file)] });
  const folder = world.drive.folder(`New films ${asha.name}`);
  world.drive.film('Newboat.mp4', makeFilm('one minute'), folder);
  await asha.open(`/r/${(await asha.makeRoom()).id}`);
  await page.getByRole('button', { name: 'Paste a link' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await expect(sheet.getByRole('listitem').filter({ hasText: 'Oldboat' })).toHaveCount(1);
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<void>();
  await page.route(`**${routes.library.videos.path}?*`, async (route) => {
    asked.resolve();
    await answer.promise;
    await route.continue();
  });
  await sheet.getByRole('searchbox').fill(world.drive.link(folder));
  await sheet.getByRole('button', { name: 'See what’s in it' }).click();
  await asked.promise;
  await expect(sheet.getByRole('combobox', { name: 'From' })).toHaveValue(/./);
  await expect(sheet.getByText('Oldboat')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Play all for everyone' })).toHaveCount(0);
  answer.resolve();
  await expect(sheet.getByRole('listitem')).toHaveText([/Newboat/]);
  await expect(sheet.getByRole('button', { name: 'Play all for everyone' })).toBeVisible();
});

test('the room’s menu offers what can be done with the film just now', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  const choice = (name: string) => page.getByRole('menuitem', { name }).or(page.getByRole('button', { name }));
  const menu = page.getByRole('button', { name: 'More for Film night' });
  await menu.click();
  await expect(choice('Share link').last()).toBeVisible();
  await expect(choice('Sleep timer')).toHaveCount(0);
  await expect(choice('Save the queue as a playlist')).toHaveCount(0);
  // The menu takes its time to leave, and doesn't take the cursor with it.
  const leaving = (time: string) =>
    page.evaluate((time) => document.documentElement.style.setProperty('--quick', time), time);
  await leaving('1s');
  await choice('Play a link').click();
  await expect(page.locator('[role=menu]')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Add videos' }).getByRole('searchbox')).toBeFocused();
  await leaving('');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await putOn(asha, world.films.add('Paper-lantern.mp4', makeFilm('one minute').file));
  await menu.click();
  await expect(choice('Save the queue as a playlist')).toBeVisible();
  await choice('Sleep timer').click();
  await expect(page.getByRole('dialog', { name: 'Sleep timer' })).toBeVisible();
  await page.keyboard.press('Escape');

  // What one can set for the rest opens over the film too, from both menus: nobody leaves the room for it.
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await menu.click();
  await choice('Settings').last().click();
  await settings.getByRole('switch', { name: 'Chat pop-ups' }).click();
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(settings).toHaveCount(0);
  await wake(page);
  await page.getByRole('button', { name: 'Film settings' }).click();
  await choice('More settings').click();
  await expect(settings.getByRole('switch', { name: 'Chat pop-ups' })).not.toBeChecked();
  await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
  await expect.poll(() => plays(page)).toBe(true);
});

test('what plays goes into a playlist from the room, for whoever may have it', async ({ world, person, isMobile }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha.open(`/r/${id}`), ravi.open(`/r/${id}`)]);
  await putOn(ravi, world.films.add(`${ravi.name}/Slow-tide.mp4`, makeFilm('one minute').file));
  for (const { page } of [ravi, asha]) await expect.poll(() => plays(page)).toBe(true);
  // On a laptop the film has a menu of its own, beside its name. A phone has one for the room and the film.
  const menu = (page: Page) => page.getByRole('button', { name: `More for ${isMobile ? 'Film night' : 'Slow-tide'}` });

  const { page } = ravi;
  await menu(page).click();
  await choose(page, 'Save to playlist');
  await page.getByRole('dialog', { name: 'Save to playlist' }).getByRole('button', { name: 'New playlist' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('By the sea');
  await page.getByRole('button', { name: 'Make playlist' }).click();
  await expect(page.getByText('Saved to By the sea')).toBeVisible();
  await expect(page.getByRole('dialog', { name: /playlist/ })).toHaveCount(0);
  await menu(page).click();
  await choose(page, 'Film details');
  await expect(page.getByRole('heading', { name: 'Slow-tide' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'By the sea' })).toBeVisible();
  await expect.poll(() => plays(page)).toBe(true);

  // It's Ravi's, and private. In the room Asha sees it, and can have it for a journey, but not for good.
  await menu(asha.page).click();
  const line = (name: string | RegExp) =>
    asha.page.getByRole('menuitem', { name }).or(asha.page.getByRole('button', { name }));
  await expect(line(/^(Download|Keep on this device)/)).toBeVisible();
  await expect(line('Save to playlist')).toHaveCount(0);
});
