import { expect, type Page, test } from '@playwright/test';
import { SCREENS } from './addresses.ts';
import { asWideAsTheWindow, sticksOut, underTheCutout } from './fits.ts';

// Long names on a small phone, with larger text, on its side, and on a tablet: a page is as wide as the window.
const SIZES = [
  { width: 320, height: 568, text: 100 },
  { width: 360, height: 740, text: 130 },
  { width: 740, height: 360, text: 100 },
  { width: 768, height: 1024, text: 100 },
];

test.use({ isMobile: true, hasTouch: true });
for (const path of SCREENS) {
  test(`${path} fits, whatever things are called`, async ({ page }) => {
    await page.goto(`${path}${path.includes('?') ? '&' : '?'}long`);
    await page.locator('h1').first().waitFor({ state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    for (const { text, ...size } of SIZES) {
      await page.setViewportSize(size);
      await page.evaluate((percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
      }, text);
      const at = `${size.width} px, text at ${text}%`;
      // What is placed by script (the circles) follows a moment after the window.
      await expect.poll(() => sticksOut(page), at).toEqual([]);
      expect(await asWideAsTheWindow(page), at).toBe(true);
    }
  });
}

test('on a phone’s side the way to You and into a room are in sight', async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await page.goto('/');
  await expect(page.getByRole('navigation').getByTitle('asha')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('article').first()).toBeInViewport({ ratio: 1 });
});

// A phone on its side has nothing at its edges any more but the camera, on the left or on the right.
const CUT = 36;
const cutOut = async (page: Page, open: string) => {
  await page.goto(open);
  await page.locator('h1').first().waitFor({ state: 'attached' });
  await page.evaluate((px) => {
    for (const side of ['l', 'r']) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`);
  }, CUT);
};
for (const path of SCREENS) {
  test(`${path} keeps clear of the camera, on a phone’s side`, async ({ page }) => {
    for (const width of [740, 851]) {
      await page.setViewportSize({ width, height: 360 });
      await cutOut(page, path);
      await expect.poll(() => underTheCutout(page, CUT), `${width} px`).toEqual([]);
    }
  });
}
for (const width of [740, 851]) {
  test(`a sheet and a message keep clear of the camera, ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 360 });
    await cutOut(page, '/');
    await page.getByRole('button', { name: 'Play or add' }).filter({ visible: true }).click();
    await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 0.9 });
    expect(await underTheCutout(page, CUT)).toEqual([]);
  });
}
