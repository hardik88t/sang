// What goes on around a film that plays: the light beside it, reactions on its line, and the call's sound with it.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import { film, plays, putOn, second, wake } from '../kit/watching.ts';

const stage = (page: Page) => page.locator('[data-stage]');
const lights = (page: Page) => page.locator('.sang-light:visible');

async function watch(world: World, people: Person[], name: string, size: { width?: number; height?: number } = {}) {
  const [first] = people as [Person];
  const { id } = await first.makeRoom();
  await Promise.all(people.map((one) => one.open(`/r/${id}`)));
  await putOn(first, world.films.add(name, makeFilm({ seconds: 60, ...size }).file));
  for (const { page } of people) await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  return id;
}

test('soft light in the blank bars beside the picture, or around it when there are none [Q-441, Q-416]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  await asha.page.emulateMedia({ colorScheme: 'dark' });
  await watch(world, [asha], 'Square-room.mp4', { width: 480, height: 360 });
  await expect(lights(asha.page)).toHaveCount(2);
  await putOn(asha, world.films.add('Wide-sea.mp4', makeFilm({ seconds: 60, width: 960, height: 400 }).file));
  await expect.poll(async () => (await film(asha.page)).width).toBe(960);
  await expect(lights(asha.page)).toHaveCount(2);
  await putOn(asha, world.films.add('Full-frame.mp4', makeFilm({ seconds: 60 }).file));
  await expect.poll(async () => (await film(asha.page)).width).toBe(640);
  await expect(lights(asha.page)).toHaveCount(0);
  await expect(stage(asha.page)).toHaveCSS('box-shadow', /36px 4px/);
  await asha.page.emulateMedia({ colorScheme: 'light' });
  await expect(stage(asha.page)).not.toHaveCSS('box-shadow', /36px 4px/);
});

test('a big reaction leaves its mark on the film’s line, and typing shows [Q-447]', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await watch(world, [asha, ravi], 'Harbour.mp4');
  await asha.page.getByRole('textbox', { name: 'Chat message' }).fill('look at');
  await expect(ravi.page.getByText(`${asha.name} is typing`)).toBeVisible();

  await ravi.page.getByRole('button', { name: 'Reactions', exact: true }).click();
  const big = asha.page.locator('[data-stage]').getByText(ravi.name, { exact: true }).waitFor();
  await ravi.page.getByRole('button', { name: '😱', exact: true }).click({ delay: 1_100 });
  await big;
  for (const { page } of [asha, ravi]) {
    await wake(page);
    await expect(page.locator('.sang-seek-marks').getByText('😱')).toBeVisible();
  }
});

test('while others talk the film goes to half its sound, for who chose that', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await asha.page.addInitScript(() => localStorage.setItem('sang:prefs', '{"duck":true}'));
  await watch(world, [asha, ravi], 'Quiet-hills.mp4');
  const loud = (page: Page) =>
    page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-film] video')?.volume);
  const [before, his] = await Promise.all([asha, ravi].map(({ page }) => loud(page)));
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  // The made-up mic beeps once a second.
  await expect.poll(() => loud(asha.page)).toBe((before ?? 0) / 2);
  await expect.poll(() => loud(asha.page)).toBe(before);
  expect(await loud(ravi.page)).toBe(his);
});

test('a companion plays no film, holds nobody up, and can pause it for everyone [Q-105, Q-106]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  await watch(world, [asha], 'Lantern.mp4');
  const phone = await asha.context.newPage();
  await phone.goto(asha.page.url());
  await phone.getByRole('button', { name: 'Companion', exact: true }).click();
  await expect(phone.getByText('Lantern').first()).toBeVisible();
  const from = await second(asha.page);
  await expect.poll(() => second(asha.page)).toBeGreaterThan(from + 1);
  expect((await film(phone)).plays).toBe(false);
  await phone.getByRole('main').getByRole('button', { name: 'Pause for everyone' }).click();
  await expect.poll(() => plays(asha.page)).toBe(false);
});
