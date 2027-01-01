// Hands on the film: what a finger and what the keys do.
import type { Page } from '@playwright/test';
import { hasFilm, isWhole, settles } from '../kit/device.ts';
import { type FilmName, makeFilm } from '../kit/film.ts';
import { box } from '../kit/room.ts';
import { expect, test, type World } from '../kit/test.ts';
import { addToQueue, film, line, plays, pointAtLine, pressLine, putOn, second, shows, wake } from '../kit/watching.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('button', { name });
const link = (world: World, name: string, film: FilmName = 'one minute') => world.films.add(name, makeFilm(film).file);

test('the speed is right after the time, and how much of the film is here at its top right', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open('/');
  await settles(asha);
  await asha.open(`/r/${id}`);
  // Its site gives a part of it and no more.
  world.films.trouble = () => ({ kind: 'stops', after: 1_500_000 });
  await putOn(asha, link(world, 'Tightrope.mp4', 'two minutes'));
  const main = page.getByRole('main');
  const part = main.getByRole('button', { name: /^\d+% of the film is on this device/ });
  await expect(part).toHaveCount(1);
  await wake(page);
  await button(page, 'Film settings').click();
  await page.getByRole('dialog').or(page.getByRole('menu')).getByText('Playback speed').click();
  await page.getByText('1.5×', { exact: true }).click();
  await page.keyboard.press('Escape');
  const speed = button(page, /^Playing at 1.5×/);
  await expect(speed).toBeVisible();
  const time = await box(main.getByText('/ 2:00').last());
  const chip = await box(speed);
  expect(chip.x - time.right).toBeGreaterThanOrEqual(0);
  expect(chip.x - time.right).toBeLessThan(12);
  expect(Math.abs(chip.cy - time.cy)).toBeLessThan(2);
  const [picture, here] = [await box(page.locator('[data-stage]')), await box(part.locator('> span'))];
  expect([here.width, here.height]).toEqual([24, 24]);
  expect(picture.right - here.right).toBeCloseTo(12, 0);
  expect(here.y - picture.y).toBeLessThan(24);
  await expect(part.locator('text')).toHaveText(/^\d+$/);
  await part.click();
  await expect(part).toHaveAccessibleName(/Carry on downloading$/);
  await wake(page);
  await part.click();
  await expect(part).toHaveAccessibleName(/Pause the download$/);
});

test('a tap on the time says how long the film still goes on, and the device remembers', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Tightrope.mp4', 'two minutes'));
  const time = button(page, /^−?\d:\d\d \/ 2:00\. Show the time/);
  await wake(page);
  await expect(time).toHaveText(/^\d:\d\d \/ 2:00$/);
  await time.click();
  await expect(time).toHaveText(/^−1:\d\d \/ 2:00$/);
  await asha.open(`/r/${id}`);
  await expect(time).toHaveText(/^−1:\d\d \/ 2:00$/);
  await wake(page);
  await time.click();
  await expect(time).toHaveText(/^\d:\d\d \/ 2:00$/);
});

test.describe('with a finger', () => {
  test.skip(({ isMobile }) => !isMobile, 'A phone only');

  test('near the film’s edge a tap brings the controls, and moves nobody', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Tightrope.mp4', 'two minutes'));
    const settings = button(page, 'Film settings');
    await expect.poll(() => shows(settings)).toBe(false);
    await pressLine(page, 0.6);
    await expect.poll(() => shows(settings)).toBe(true);
    expect(await second(page)).toBeLessThan(20);
    // Now that it can be seen, a tap on the line goes there.
    await pressLine(page, 0.6);
    await expect.poll(() => second(page)).toBeGreaterThan(70);
  });

  test('a tap in the middle of the film brings the controls, and the film plays on', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Tightrope.mp4', 'two minutes'));
    const pause = button(page, 'Pause for everyone');
    await expect.poll(() => shows(pause)).toBe(false);
    const { x = 0, y = 0, width = 0, height = 0 } = (await pause.boundingBox()) ?? {};
    const tap = () => page.touchscreen.tap(x + width / 2, y + height / 2);
    await tap();
    await expect.poll(() => shows(pause)).toBe(true);
    const was = await second(page);
    await expect.poll(() => second(page)).toBeGreaterThan(was + 0.2);
    // Now that it can be seen, it can be pressed.
    await tap();
    await expect(button(page, 'Play for everyone')).toBeVisible();
  });

  test('a button that can’t be seen can’t be pressed: the tap brings the controls', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Tightrope.mp4', 'two minutes'));
    const settings = button(page, 'Film settings');
    const box = await settings.boundingBox();
    if (!box) throw new Error('No film settings on this page');
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Asked of the page itself: a sheet that opens a moment later would be missed by looking for it.
    const pressable = () => page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('button'), at);
    await expect.poll(() => shows(settings)).toBe(false);
    expect(await pressable()).toBe(false);
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(() => shows(settings)).toBe(true);
    expect(await pressable()).toBe(true);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test.describe('with a mouse', () => {
  test.skip(({ isMobile }) => isMobile, 'A laptop only');

  for (const [which, late, early] of [
    ['two minutes', '1:30', '0:30'],
    ['MKV with AC-3', '0:45', '0:15'],
  ] as const)
    test(`the film’s line shows the picture there, once it’s on this device: ${which}`, async ({ world, person }) => {
      const asha = await person('asha');
      const { page } = asha;
      const { key } = await hasFilm(asha, world, 'Harbour', which);
      await asha.open('/library');
      await settles(asha);
      await asha.open(`/watch/${key}`);
      await expect.poll(() => isWhole(page), { timeout: 20_000 }).toBe(true);
      await wake(page);
      const picture = line(page).locator('video');
      const shown = () => picture.evaluate((el: HTMLVideoElement) => (el.seeking ? -1 : el.currentTime / el.duration));
      for (const [part, time] of [
        [0.752, late],
        [0.252, early],
      ] as const) {
        await pointAtLine(page, part);
        await expect(line(page)).toContainText(time);
        await expect(picture).toBeVisible();
        await expect.poll(shown).toBeCloseTo(part, 1);
      }
      // Pointing at it moves nobody.
      expect(await second(page)).toBeLessThan(15);
      await wake(page);
      await expect(picture).toHaveCount(0);
    });

  test('of a film that isn’t whole on this device the line says the time alone', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    world.films.trouble = () => ({ kind: 'stops', after: 1_500_000 });
    const { key } = await hasFilm(asha, world, 'Tightrope', 'two minutes');
    await asha.open('/library');
    await settles(asha);
    await asha.open(`/watch/${key}`);
    await expect.poll(() => second(page)).toBeGreaterThan(1);
    await wake(page);
    // What would show it has come, and shows nothing.
    const come = page.waitForResponse(/SeekPicture/);
    await pointAtLine(page, 0.5);
    await (await come).finished();
    await pointAtLine(page, 0.6);
    await expect(line(page)).toContainText('1:12');
    await expect(line(page).locator('video')).toHaveCount(0);
  });
});

test.describe('with a keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'A laptop only');

  test('keys work, also while a message shows, and not while one types', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Clockwork.mp4', 'two minutes'));
    await expect.poll(() => second(page)).toBeGreaterThan(1);
    await addToQueue(asha, link(world, 'Second-hand.mp4'));
    await expect(page.getByText('In the queue: Second-hand')).toBeVisible();
    await page.getByRole('searchbox').press('k');
    expect(await plays(page)).toBe(true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('searchbox')).toBeHidden();
    await page.keyboard.press('k');
    await expect.poll(() => plays(page)).toBe(false);
    await page.keyboard.press('5');
    await expect.poll(() => second(page)).toBeGreaterThan(59);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => second(page)).toBeLessThan(56);
    await page.keyboard.press('>');
    await expect(button(page, /Playing at 1.25×/)).toBeVisible();
    await page.keyboard.press('m');
    await expect.poll(async () => (await film(page)).silent).toBe(true);
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keys' })).toBeVisible();
  });
});
