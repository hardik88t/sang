// Hands on the film: what a finger and what the keys do.
import type { Page } from '@playwright/test';
import { type FilmName, makeFilm } from '../kit/film.ts';
import { expect, test, type World } from '../kit/test.ts';
import { addToQueue, film, plays, pressLine, putOn, second, shows } from '../kit/watching.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('button', { name });
const link = (world: World, name: string, film: FilmName = 'one minute') => world.films.add(name, makeFilm(film).file);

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
