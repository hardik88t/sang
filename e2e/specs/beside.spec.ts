// What goes on around a film that plays: reactions on its line, the call's sound with it, and a second device.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test, type World } from '../kit/test.ts';
import { film, plays, putOn, runsPast, second, wake } from '../kit/watching.ts';

async function watch(world: World, people: Person[], name: string) {
  const [first] = people as [Person];
  const { id } = await first.makeRoom();
  await comeIn(id, ...people);
  await putOn(first, world.films.add(name, makeFilm('one minute').file));
  await runsPast(0.5, ...people.map(({ page }) => page));
}

test('a big reaction leaves its mark on the film’s line, and typing shows [Q-447]', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await watch(world, [asha, ravi], 'Harbour.mp4');
  await asha.page.getByRole('textbox', { name: 'Chat message' }).fill('look at');
  await expect(ravi.page.getByText(`${asha.name} is typing`)).toBeVisible();

  await ravi.page.getByRole('button', { name: 'Reactions', exact: true }).click();
  const big = asha.page.locator('[data-stage]').getByText(ravi.name, { exact: true }).waitFor();
  await ravi.page.locator('[data-emoji-row]').getByRole('button', { name: '😱', exact: true }).click({ delay: 1_100 });
  await big;
  for (const { page } of [asha, ravi]) {
    await wake(page);
    const marks = page.locator('.sang-seek-marks').getByText('😱');
    await expect(marks).toBeVisible();
    // It goes with the controls, and then nothing lies on the film.
    await expect
      .poll(() => marks.evaluateAll((all) => all.some((el) => el.checkVisibility({ opacityProperty: true }))))
      .toBe(false);
  }
});

test('while others talk the film goes to half its sound, for who chose that', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await asha.page.addInitScript(() => localStorage.setItem('sang:prefs', '{"duck":true}'));
  await watch(world, [asha, ravi], 'Quiet-hills.mp4');
  const loud = (page: Page) =>
    page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-film] video')?.volume);
  const [before, his] = await Promise.all([asha, ravi].map(({ page }) => loud(page)));
  // The button is one of the film's controls, and those go away by themselves.
  await wake(asha.page);
  await asha.page.getByRole('button', { name: 'Start a call' }).click();
  await wake(ravi.page);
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
