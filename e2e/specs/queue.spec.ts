// What waits in a room: how it gets there, and what is seen of it.
import { makeFilm } from '../kit/film.ts';
import { expect, test } from '../kit/test.ts';
import { plays } from '../kit/watching.ts';

test('a pasted Drive folder opens, and its films wait with their pictures and lengths', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const folder = world.drive.folder(`Tide films ${asha.name}`);
  for (const name of ['Tide 1.mp4', 'Tide 2.mp4', 'Tide 3.mp4']) world.drive.film(name, makeFilm('one minute'), folder);
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await page.getByRole('button', { name: 'Paste a link' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await expect(sheet.getByRole('searchbox')).toBeFocused();
  await page.keyboard.insertText(world.drive.link(folder));
  await expect(sheet.getByRole('button', { name: 'Play it now' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'See what’s in it' }).click();
  await expect(sheet.getByRole('listitem')).toHaveCount(3);
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await expect.poll(() => plays(page)).toBe(true);

  await page.getByRole('main').getByRole('button', { name: 'Queue, 2 waiting' }).first().click();
  const next = page.getByRole('region', { name: 'Next' });
  await expect(next.getByRole('listitem')).toHaveCount(2);
  for (const row of await next.getByRole('listitem').all()) {
    await expect(row).toContainText('1:00');
    await expect(row.locator('img')).toBeVisible();
  }
});
