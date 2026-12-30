import { expect, type Locator, test } from '@playwright/test';
import { clashes } from './clashes.ts';

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const LAPTOP = { viewport: { width: 1366, height: 768 } };

// Whatever a test left open: menus, sheets, messages.
test.afterEach(async ({ page }) => expect(await clashes(page), 'no class against another').toEqual([]));

for (const [name, use] of [
  ['phone', PHONE],
  ['laptop', LAPTOP],
] as const) {
  test.describe(name, () => {
    test.use(use);

    test('a sheet takes the focus, keeps it, and gives it back', async ({ page }) => {
      await page.goto('/rooms');
      const opener = page.getByRole('button', { name: 'New room' }).filter({ visible: true });
      await opener.focus();
      await page.keyboard.press('Enter');
      const sheet = page.getByRole('dialog', { name: 'New room' });
      await expect(sheet).toBeVisible();
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press('Tab');
        expect(await sheet.evaluate((el) => el.contains(document.activeElement)), `Tab ${i + 1} stays in`).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(opener).toBeFocused();
    });

    test('Back closes what is open, one step at a time, before it leaves the page', async ({ page }) => {
      await page.goto('/library');
      await page.getByRole('link', { name: 'Rooms', exact: true }).filter({ visible: true }).click();
      await page.getByRole('button', { name: 'New room' }).filter({ visible: true }).click();
      await page.getByRole('button', { name: /Who can open it/ }).click();
      await expect(page.getByRole('dialog', { name: 'Who can open this room' })).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('dialog', { name: 'New room' })).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('dialog')).toBeHidden();
      expect(new URL(page.url()).pathname).toBe('/rooms');
      await page.goBack();
      await expect(page).toHaveTitle('Library · Sang');
    });

    test('⋮ opens, does one thing, closes', async ({ page }) => {
      await page.goto('/library?tab=videos');
      const more = page.getByRole('button', { name: 'More for Tidewater' });
      await more.click();
      const first =
        name === 'phone'
          ? page.getByRole('button', { name: 'Details' })
          : page.getByRole('menuitem', { name: 'Details' });
      await expect(first).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(first).toBeHidden();
      await expect(more).toBeFocused();
      await more.click();
      await first.click();
      await expect(page).toHaveTitle('Tidewater · Sang');
      await page.goBack();
      await expect(page).toHaveTitle('Library · Sang');
    });

    test('a picked video stays picked while others are, and Escape stops it', async ({ page }) => {
      await page.goto('/library?tab=videos');
      const row = page.getByRole('link', { name: 'Tidewater' });
      const box = await row.boundingBox();
      if (!box) throw new Error('no row');
      await page.mouse.move(box.x + 20, box.y + 10);
      await page.mouse.down();
      const bar = page.getByRole('toolbar', { name: 'With the picked videos' });
      await expect(bar).toContainText('1 picked');
      await page.mouse.up();
      await page.getByRole('button', { name: 'Ember Road', exact: true }).click();
      await expect(bar).toContainText('2 picked');
      await page.keyboard.press('Escape');
      await expect(bar).toBeHidden();
    });

    test('a message lies above the bar of the picked videos, and the film in the corner too', async ({ page }) => {
      await page.goto('/library?tab=videos&mini=1');
      const hold = async () => {
        await page.getByRole('link', { name: 'Tidewater' }).hover({ position: { x: 20, y: 10 } });
        await page.mouse.down();
        await expect(bar).toBeVisible();
        await page.mouse.up();
      };
      const bar = page.getByRole('toolbar', { name: 'With the picked videos' });
      const top = async () => (await bar.boundingBox())?.y ?? 0;
      const bottom = (it: Locator) => it.evaluate((el) => el.getBoundingClientRect().bottom);
      await hold();
      await bar.getByRole('button', { name: 'Watched' }).click();
      if (await bar.isHidden()) await hold();
      const message = page.getByRole('region', { name: 'Notifications' }).getByRole('dialog');
      await expect(message).toBeVisible();
      await expect.poll(async () => (await top()) - (await bottom(message))).toBeGreaterThan(4);
      expect((await top()) - (await bottom(page.locator('[data-corner]')))).toBeGreaterThan(4);
    });

    test('a playlist can be put in order with the keys alone', async ({ page }) => {
      await page.goto('/playlist/fri');
      await page.getByRole('button', { name: 'Reorder' }).click();
      const handle = page.getByRole('button', { name: /^Move Ember Road/ });
      await handle.focus();
      await page.keyboard.press('ArrowUp');
      await expect(page.locator('ol h3').first()).toHaveText('Ember Road');
      await expect(handle).toBeFocused();
    });

    test('search finds as you type, and the arrow keys walk through it', async ({ page }) => {
      await page.goto('/');
      await page.locator('h1').first().waitFor({ state: 'attached' });
      if (name === 'laptop') await page.keyboard.press('/');
      else await page.getByRole('button', { name: 'Search, or paste a link' }).click();
      await page.getByRole('searchbox').fill('harbour');
      await expect(page.getByRole('link', { name: /Harbour Lights/ })).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(page).toHaveTitle('Harbour Lights · Sang');
      await expect(page.getByRole('dialog')).toBeHidden();
    });
  });
}

test('faces are drawn, not left at a letter, and what is said can be read', async ({ page }) => {
  await page.goto('/rooms/friday');
  await expect(page.locator('main img[src^="data:image/svg"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Share link' }).click();
  await expect(page.getByText('Room link copied')).toBeVisible();
});

test('a keyboard reaches every film once, and its menu', async ({ page }) => {
  await page.setViewportSize(LAPTOP.viewport);
  await page.goto('/library?tab=videos');
  await page.getByRole('link', { name: 'The Lantern Keeper' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'More for The Lantern Keeper' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Tidewater' })).toBeFocused();
});

test('the name drawn on a film without a picture lies clear of what else is on it', async ({ page }) => {
  for (const width of [320, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    await page.goto('/');
    const film = page.locator('[data-on-film]').filter({ hasText: 'Letters from the Lighthouse' }).first();
    const name = await film.getByText('Letters from the Lighthouse').boundingBox();
    const badge = await film.getByText('Watched').boundingBox();
    if (!name || !badge) throw new Error('A name and a badge should be drawn');
    expect(name.y, `${width} px`).toBeGreaterThanOrEqual(badge.y + badge.height);
  }
});
