import type { Locator, Page } from '@playwright/test';
import { expect } from './test.ts';

/** A finger that stays on a video, or a mouse held down: it's picked, and a tap picks others with it. */
export async function hold(page: Page, on: Locator) {
  const box = await on.boundingBox();
  if (!box) throw new Error('Nothing there to hold');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.getByText('1 picked')).toBeVisible();
  await page.mouse.up();
}
