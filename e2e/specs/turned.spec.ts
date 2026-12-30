// A phone turned on its side shows nothing but Sang: the browser's address and the phone's clock go away.
import type { Page } from '@playwright/test';
import { box, comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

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
