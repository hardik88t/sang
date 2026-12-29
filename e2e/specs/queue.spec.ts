// What waits in a room: how it gets there, and what is seen of it.
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { expect, test } from '../kit/test.ts';
import { plays, pressLine, putOn, wake } from '../kit/watching.ts';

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

  await page.getByRole('main').getByRole('button', { name: 'Queue, 2 waiting' }).first().click();
  const next = page.getByRole('region', { name: 'Next' });
  await expect(next.getByRole('listitem')).toHaveCount(2);
  for (const row of await next.getByRole('listitem').all()) {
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

  // Nothing waits any more, and the folder goes on after this one.
  await pick('Empty the queue');
  await wake(page);
  await pressLine(page, 0.97);
  await expect(page.getByRole('status').filter({ hasText: 'Next: Tide 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Play it' }).click();
  await expect(page.getByRole('region', { name: 'Playing now' })).toContainText('Tide 2');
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
  await expect(sheet.getByRole('listitem')).toHaveText([/Oldboat/]);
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
  await choice('Play a link').click();
  await expect(page.getByRole('dialog', { name: 'Add videos' }).getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await putOn(asha, world.films.add('Paper-lantern.mp4', makeFilm('one minute').file));
  await menu.click();
  await expect(choice('Save the queue as a playlist')).toBeVisible();
  await choice('Sleep timer').click();
  await expect(page.getByRole('dialog', { name: 'Sleep timer' })).toBeVisible();
});
