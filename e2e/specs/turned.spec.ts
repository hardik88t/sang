// A phone turned on its side shows nothing but Sang: the browser's address and the phone's clock go away.
import type { Page } from '@playwright/test';
import { comeIn } from '../kit/room.ts';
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
