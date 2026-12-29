// The film on a TV, which is a made-up one: it takes 0.7 s to do as it's told, as the real ones do.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { onTv } from '../kit/tv.ts';
import { apart, choose, film, plays, putOn, second, wake } from '../kit/watching.ts';

/** The button is among the film's on a wide screen, and in its settings on an upright phone. */
async function playOnTv(page: Page) {
  await wake(page);
  const button = page.getByRole('main').getByRole('button', { name: 'Play on a TV' });
  if (!(await button.isVisible())) {
    await page.getByRole('main').getByRole('button', { name: 'Film settings' }).click();
    return page.getByRole('dialog').getByRole('button', { name: 'Play on a TV' }).click();
  }
  await button.click();
}

test('the film goes to a TV in the room’s time, does as the room does, and comes back [Q-438]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await comeIn(id, asha, ravi);
  await putOn(asha, world.films.add('Harbour.mp4', makeFilm('two minutes').file));
  for (const { page } of [asha, ravi]) await expect.poll(() => second(page)).toBeGreaterThan(0.5);

  await playOnTv(asha.page);
  await expect(asha.page.getByText('Playing on Living room TV')).toBeVisible();
  await expect.poll(async () => (await onTv(asha.page)).second).toBeGreaterThan(2);
  const off = async () => Math.abs((await onTv(asha.page)).second - (await second(ravi.page)));
  // While the TV loads, the room waits for it.
  await expect.poll(() => plays(ravi.page)).toBe(true);
  await expect.poll(off).toBeLessThan(1.5);
  expect(await film(asha.page)).toMatchObject({ plays: false });
  expect((await onTv(asha.page)).volume).toBe(0.3); // the TV's own, as it was

  await wake(ravi.page);
  await ravi.page.getByRole('main').getByRole('button', { name: 'Pause for everyone' }).first().click();
  await expect.poll(async () => (await onTv(asha.page)).paused).toBe(true);
  await wake(ravi.page);
  await ravi.page.getByRole('main').getByRole('button', { name: 'Play for everyone' }).first().click();
  await expect.poll(async () => (await onTv(asha.page)).paused).toBe(false);

  await asha.page.getByRole('button', { name: 'Play here again' }).click();
  await expect.poll(async () => (await film(asha.page)).plays).toBe(true);
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
});

test('another sound track waits here while a TV plays the film with its own sound', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await putOn(asha, world.films.add('Harbour.mp4', makeFilm('two minutes').file));
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  const beside = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('audio')].some((one) => one.src.startsWith('blob:') && !one.paused),
    );
  const sheet = page.getByRole('dialog');
  const openSound = async () => {
    await wake(page);
    await page.getByRole('main').getByRole('button', { name: 'Film settings' }).click();
    await choose(page, /^Sound track/);
  };
  await openSound();
  await sheet.getByLabel('Use a sound file from this device').last().setInputFiles(makeFilm('one minute').file);
  await expect.poll(beside).toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await playOnTv(page);
  await expect.poll(async () => (await onTv(page)).second).toBeGreaterThan(1);
  expect(await beside()).toBe(false);
  await openSound();
  await expect(sheet).toContainText('A TV plays the film’s own sound');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await page.getByRole('button', { name: 'Play here again' }).click();
  await expect.poll(beside).toBe(true);
});

test('the TV stops when they leave, and is found from the next room too', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const links = ['Harbour', 'Ferry'].map((name) => world.films.add(`${name}.mp4`, makeFilm('one minute').file));
  const rooms = [await asha.makeRoom('First'), await asha.makeRoom('Second')];
  await comeIn(rooms[0]?.id ?? '', asha);
  await putOn(asha, links[0] ?? '');
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await playOnTv(page);
  await expect.poll(async () => (await onTv(page)).second).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  // Its page stays the same one: only a page that loads again would ask for the TV anew.
  await page
    .getByRole('link', { name: /^Second/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Second' })).toBeAttached();
  await expect.poll(async () => (await onTv(page)).paused).toBe(true);
  await putOn(asha, links[1] ?? '');
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await playOnTv(page);
  await expect.poll(async () => (await onTv(page)).address).toContain('Ferry');
});
