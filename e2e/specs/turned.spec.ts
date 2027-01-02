// A phone turned on its side shows nothing but Sang: the browser's address and the phone's clock go away.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { box, comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { putOn, shows, wake } from '../kit/watching.ts';

test.skip(({ isMobile }) => !isMobile, 'A phone only');

const UPRIGHT = { width: 412, height: 839 };
const SIDE = { width: 839, height: 412 };
const full = (page: Page) => page.evaluate(() => document.fullscreenElement !== null);

test('a page fills the screen while the phone lies on its side, and no longer', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  expect(await full(page)).toBe(false);
  await page.setViewportSize(SIDE);
  await expect.poll(() => full(page)).toBe(true);
  // From page to page it stays.
  await page.getByRole('link', { name: 'Library' }).tap();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  expect(await full(page)).toBe(true);
  await page.setViewportSize(UPRIGHT);
  await expect.poll(() => full(page)).toBe(false);
});

test('who takes the bars back has them until the next turn, and a room follows the phone too', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await page.setViewportSize(SIDE);
  await expect.poll(() => full(page)).toBe(true);
  await page.evaluate(() => document.exitFullscreen()); // as the phone's own gesture does
  await expect.poll(() => full(page)).toBe(false);
  await page.setViewportSize(UPRIGHT);
  await page.setViewportSize(SIDE);
  await expect.poll(() => full(page)).toBe(true);
  await page.setViewportSize(UPRIGHT);
  await expect.poll(() => full(page)).toBe(false);
  // Upright, the room is a room again: not only its film, in the middle of the screen.
  await expect(page.getByRole('textbox', { name: 'Chat message' })).toBeVisible();
});

test('a finger may miss an emoji by a few pixels, and the bar is no wider for it', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await page.setViewportSize(SIDE);
  const bar = page.getByRole('region', { name: 'Reactions' });
  const emoji = bar.getByRole('button', { name: '😂' });
  /** Whether a finger there presses the emoji. */
  const pressed = (x: number, y: number) =>
    emoji.evaluate((button, at) => document.elementFromPoint(at.x, at.y) === button, { x, y });
  for (const side of ['right', 'bottom', 'left'] as const) {
    if (side !== 'right') {
      await bar.getByRole('button', { name: /^Move the reactions bar/ }).focus();
      await page.keyboard.press(side === 'left' ? 'ArrowLeft' : 'ArrowDown');
      await expect(bar).toHaveAttribute('data-side', side);
    }
    await expect(bar).toHaveCSS('transform', 'none'); // it has come in
    const { cx, cy, width, height } = await box(emoji);
    expect([width, height]).toEqual([31.5, 31.5]);
    const around = await box(bar);
    expect(side === 'bottom' ? around.height : around.width).toBeCloseTo(40.5, 1);
    for (const off of [-21, 21])
      expect(await (side === 'bottom' ? pressed(cx, cy + off) : pressed(cx + off, cy)), `${side}, ${off}`).toBe(true);
    // Nothing in it moves the other way.
    const slack = await bar
      .locator('.sang-bar-list')
      .evaluate(
        (list, lies) => (lies ? list.scrollHeight - list.clientHeight : list.scrollWidth - list.clientWidth),
        side === 'bottom',
      );
    expect(slack).toBe(0);
  }
});

test('a reaction leaves the picture as it is, also while the screen is locked', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await putOn(asha, world.films.add('Tightrope.mp4', makeFilm('two minutes').file));
  await page.setViewportSize(SIDE);
  const main = page.getByRole('main');
  const settings = main.getByRole('button', { name: 'Film settings' });
  const title = main.getByRole('button', { name: /^Tightrope/ });
  const react = async (emoji: string) => {
    await page.getByRole('region', { name: 'Reactions' }).getByRole('button', { name: emoji }).tap();
    await expect(page.locator('.sang-float').filter({ hasText: emoji })).toHaveCount(1);
  };
  await expect.poll(() => shows(settings)).toBe(false);
  await react('😂');
  expect(await shows(settings)).toBe(false);
  expect(await shows(title)).toBe(false);

  await wake(page);
  await main.getByRole('button', { name: 'Lock the screen' }).tap();
  await expect.poll(() => shows(title)).toBe(false);
  await react('😱');
  expect(await shows(title)).toBe(false);
  await expect(page.getByRole('button', { name: 'Tap to unlock' })).toHaveCount(0);
  // A finger that stays on the film makes it go twice as fast, as when it isn't locked.
  const { cx, cy } = await box(page.locator('[data-stage]'));
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
  await expect(page.getByText('2× for everyone')).toBeVisible();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByText('2× for everyone')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tap to unlock' })).toHaveCount(0);
  // And it still says how to unlock it, and then all of it is back.
  await page.touchscreen.tap(cx, cy);
  await page.getByRole('button', { name: 'Tap to unlock' }).tap();
  await expect.poll(() => shows(title)).toBe(true);
});

test('the emoji bar stays over the film when the chat opens, and the chat has no second row of them', async ({
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await page.setViewportSize(SIDE);
  const bar = page.getByRole('region', { name: 'Reactions' });
  await expect(bar).toBeVisible();
  await page.getByRole('button', { name: 'Chat', exact: true }).tap();
  await expect(page.getByRole('textbox', { name: 'Chat message' })).toBeVisible();
  await expect(bar).toBeVisible();
  const film = await box(page.locator('[data-stage]'));
  await expect.poll(async () => (await box(bar)).right).toBeLessThan(film.right);
  // The button for it stays among the film's, and the chat has none.
  await expect(page.getByRole('button', { name: 'Reactions', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hide the reactions bar' }).tap();
  await expect(bar).toBeHidden();
  await page.getByRole('button', { name: 'Show the reactions bar' }).tap();
  await expect(bar).toBeVisible();
  await expect(page.locator('[data-emoji-row]')).toHaveCount(0);
});

test('beside the chat the film’s buttons fit, on the smallest phones too', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await putOn(asha, world.films.add('Tightrope.mp4', makeFilm('two minutes').file));
  await page.setViewportSize(SIDE);
  await wake(page);
  await page.getByRole('button', { name: 'Chat', exact: true }).tap();
  const main = page.getByRole('main');
  for (const [width, height] of [
    [915, 412],
    [740, 360],
    [640, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    await wake(page);
    const stage = await box(page.locator('[data-stage]'));
    const last = await box(main.getByRole('button', { name: 'Leave fullscreen' }));
    expect(last.right, `${width}`).toBeLessThanOrEqual(stage.right);
    for (const name of ['Hide the reactions bar', 'Film settings', 'Lock the screen', 'Leave fullscreen'])
      expect((await box(main.getByRole('button', { name }))).width, `${name} at ${width}`).toBeGreaterThanOrEqual(36);
  }
});
