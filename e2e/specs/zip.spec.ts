// A link to a zip of films: nothing of it is unpacked beforehand, they play straight out of it.

import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { apart, film, plays, pressLine, second, wake } from '../kit/watching.ts';
import { makeZip } from '../kit/zip.ts';

const together = async (a: Page, b: Page) => {
  await expect.poll(async () => (await plays(a)) && (await plays(b))).toBe(true);
  // Who comes in the middle can be a second behind, and makes up for it by going faster, by a twentieth or so: that can
  // take longer than the ten seconds a test waits for other things.
  await expect.poll(async () => (await apart(a, b)).p95, { timeout: 20_000 }).toBeLessThan(120);
};
/** To a part of a film of one minute. */
async function jump(page: Page, to: number) {
  await wake(page);
  await pressLine(page, to);
  await expect.poll(() => second(page)).toBeGreaterThan(60 * to - 1);
}

test('a link to a zip becomes a playlist, and its films play together, one after the other [Q-260] [Q-261] [Q-262]', async ({
  world,
  person,
}, info) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const { file } = makeFilm('one minute');
  const zip = makeZip(info.outputPath('zip'), [
    { name: 'Lantern Bay/Episode 10.mp4', file },
    { name: 'Lantern Bay/Read me.txt', file: import.meta.filename },
    { name: 'Lantern Bay/Episode 2.mp4', file },
    { name: 'Lantern Bay/Episode 1.mp4', file },
  ]);
  const link = world.films.add(`${asha.name}/Lantern.Bay.zip`, zip, 'application/zip');
  const { id } = await asha.makeRoom();
  await comeIn(id, asha, ravi);

  await page.getByRole('button', { name: 'Paste a link' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await sheet.getByRole('searchbox').fill(link);
  await sheet.getByRole('button', { name: 'See what’s in it' }).click();
  const episodes = [/^Episode 1Lantern/, /^Episode 2Lantern/, /^Episode 10Lantern/];
  await expect(sheet.getByRole('listitem')).toHaveText(episodes);
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await expect.poll(() => plays(page)).toBe(true);

  const now = page.getByRole('listitem').filter({ hasText: 'Playing now' });
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: 'Queue, 2 waiting' }).first().click();
  await expect(now).toContainText('Episode 1');
  await jump(page, 0.5);
  await together(page, ravi.page);
  expect(await second(ravi.page)).toBeGreaterThan(29);
  await jump(page, 0.97);
  await expect(now).toContainText('Episode 2');
  await together(page, ravi.page);

  await asha.open('/library');
  await page.getByRole('main').getByRole('link', { name: 'Lantern Bay' }).first().click();
  await expect(page.getByRole('main').getByRole('link', { name: /^Episode \d+$/ })).toHaveCount(3);
});

test('a film that is squeezed into its zip plays from any place too [Q-262] [Q-271]', async ({
  world,
  person,
}, info) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { keeps: false })]);
  // Its sound is one that browsers don't play by themselves.
  const { file } = makeFilm('MKV with AC-3');
  const zip = makeZip(info.outputPath('zip'), [{ name: 'Tide.mkv', file, squeezed: true }]);
  const links = [world.films.add(`${asha.name}/Tide.zip`, zip, 'application/zip')];
  const { playlists } = await asha.call(routes.library.add, { links });
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}?playlist=${playlists[0]?.id}`);
  await expect.poll(() => plays(asha.page)).toBe(true);
  await jump(asha.page, 0.6);
  // Someone who comes now starts in the middle.
  await ravi.open(`/r/${id}`);
  await together(asha.page, ravi.page);
  expect(await second(ravi.page)).toBeGreaterThan(35);
  for (const { page } of [asha, ravi]) expect((await film(page)).silent).toBe(false);
});
