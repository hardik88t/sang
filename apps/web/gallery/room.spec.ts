import { expect, type Page, test } from '@playwright/test';
import { clashes } from './clashes.ts';

const UPRIGHT = { width: 390, height: 844 };
const SIDE = { width: 844, height: 390 };
const LAPTOP = { width: 1366, height: 768 };
const TOUCH = { viewport: UPRIGHT, isMobile: true, hasTouch: true };

const stage = (page: Page) => page.locator('[data-stage]');
/** What is wider than the window beside the film. */
const beside = (page: Page) =>
  page
    .getByRole('complementary')
    .evaluate((el) =>
      [el, ...el.querySelectorAll<HTMLElement>('div, ol, form')]
        .filter((one) => one.clientWidth && one.scrollWidth > one.clientWidth + 1)
        .map((one) => one.className),
    );
const play = (page: Page) => page.getByRole('button', { name: /^(Play|Pause) for everyone$/ });

// Whatever a test left open: menus, sheets, messages.
test.afterEach(async ({ page }) => expect(await clashes(page), 'no class against another').toEqual([]));

test.describe('a phone', () => {
  test.use(TOUCH);

  test('the film is never made anew: turned, small, back, wide', async ({ page }) => {
    await page.goto('/r/friday?mini=1');
    await stage(page).evaluate((el) => {
      (window as unknown as { film: Element }).film = el;
    });
    const same = () => stage(page).evaluate((el) => (window as unknown as { film: Element }).film === el);
    for (const size of [SIDE, LAPTOP, UPRIGHT]) {
      await page.setViewportSize(size);
      expect(await same(), JSON.stringify(size)).toBe(true);
    }
    // Gone by themselves: a tap while they show would send them away.
    await expect(play(page).locator('xpath=..')).toHaveCSS('opacity', '0', { timeout: 4000 });
    await stage(page).tap();
    await page.getByRole('button', { name: 'Keep watching in a corner' }).tap();
    await expect(page).toHaveTitle('Library · Sang');
    expect((await stage(page).boundingBox())?.width).toBeLessThan(260);
  });

  test('turning it leaves only the film; what was typed waits in the chat', async ({ page }) => {
    await page.goto('/r/friday?paused=1');
    const message = page.getByRole('textbox', { name: 'Chat message' });
    await message.fill('is that the');
    await page.setViewportSize(SIDE);
    await expect(message).toBeHidden();
    expect((await stage(page).boundingBox())?.width).toBe(SIDE.width);
    await page.getByRole('button', { name: 'Chat', exact: true }).tap();
    await expect(message).toHaveValue('is that the');
    // The film keeps two thirds of the screen, and what is beside it fits.
    expect((await stage(page).boundingBox())?.width).toBeCloseTo(SIDE.width * 0.66, 0);
    expect(await beside(page), 'the chat').toEqual([]);
    for (const [name, opens] of [
      ['Queue', page.getByRole('main').getByRole('button', { name: /^Queue/ })],
      ['People', page.getByRole('main').getByRole('button', { name: /^The Lantern Keeper/ })],
    ] as const) {
      await opens.tap();
      await expect(page.getByRole('complementary').getByRole('heading', { name })).toBeVisible();
      expect(await beside(page), name).toEqual([]);
    }
    await page.getByRole('button', { name: 'Close people' }).tap();
    expect((await stage(page).boundingBox())?.width).toBe(SIDE.width);
    await page.setViewportSize(UPRIGHT);
    await expect(message).toBeVisible();
  });

  test('controls go by themselves while it plays, and the first tap only brings them back', async ({ page }) => {
    await page.goto('/r/friday');
    await expect(play(page)).toHaveCSS('opacity', '1');
    const shown = play(page).locator('xpath=..');
    await expect(shown).toHaveCSS('opacity', '0', { timeout: 4000 });
    await stage(page).tap(); // right on the button that isn't there
    await expect(shown).toHaveCSS('opacity', '1');
    await expect(page.getByRole('button', { name: 'Pause for everyone' })).toBeVisible();
  });
});

for (const [name, size] of Object.entries({ upright: UPRIGHT, side: SIDE, laptop: LAPTOP })) {
  test(`nothing lies where the circles start: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/r/friday?paused=1');
    await expect(play(page)).toBeVisible();
    const film = await stage(page).boundingBox();
    if (!film) throw new Error('no film');
    const under = await page.locator('[data-stage] button:not([aria-hidden])').evaluateAll(
      (all, { right, top, width }) =>
        all
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.right > right - width &&
              r.top < top + 12 + Math.max(60, Math.min(96, 0.14 * Math.min(innerWidth, innerHeight))) &&
              r.bottom > top &&
              !el.textContent?.trim()
            );
          })
          .map((el) => el.getAttribute('aria-label')),
      { right: film.x + film.width, top: film.y, width: Math.min(film.width * 0.6, 420) },
    );
    expect(under).toEqual([]);
  });
}

test.describe('a laptop', () => {
  test.use({ viewport: LAPTOP });

  test('closing the window beside the film makes the film bigger, and it all fits without scrolling', async ({
    page,
  }) => {
    await page.goto('/r/friday?paused=1');
    await expect(stage(page)).toBeVisible();
    const before = (await stage(page).boundingBox())?.width ?? 0;
    await page.getByRole('button', { name: 'Close, and make the film bigger' }).click();
    await expect(page.getByRole('textbox', { name: 'Chat message' })).toBeHidden();
    const after = await stage(page).boundingBox();
    expect(after?.width).toBeGreaterThan(before + 100);
    expect((after?.y ?? 0) + (after?.height ?? 999)).toBeLessThan(LAPTOP.height - 56);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  });

  test('the keyboard brings the controls back', async ({ page }) => {
    await page.goto('/r/friday');
    const shown = play(page).locator('xpath=ancestor::div[contains(@class,"transition-opacity")][1]');
    await expect(shown).toHaveCSS('opacity', '0', { timeout: 4000 });
    await play(page).focus();
    await expect(shown).toHaveCSS('opacity', '1');
  });

  test('the words around the film and the chat stay as bright as they are while it plays', async ({ page }) => {
    await page.goto('/r/friday');
    const controls = play(page).locator('xpath=ancestor::div[contains(@class,"transition-opacity")][1]');
    await expect(controls).toHaveCSS('opacity', '0', { timeout: 4000 });
    for (const words of [
      page.getByRole('button', { name: 'Share link' }),
      page.getByRole('heading', { name: 'The Lantern Keeper' }).last(),
      page.getByRole('complementary', { name: 'Beside the film' }),
    ]) {
      const dimmest = await words.evaluate((e) => {
        let least = 1;
        for (let up: Element | null = e; up; up = up.parentElement) {
          least = Math.min(least, Number(getComputedStyle(up).opacity));
        }
        return least;
      });
      expect(dimmest).toBe(1);
    }
  });

  test('the small film goes to the corner it is pulled to, and a click takes you back', async ({ page }) => {
    await page.goto('/library?mini=1');
    const box = await stage(page).boundingBox();
    if (!box) throw new Error('no film');
    await page.mouse.move(box.x + 150, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(300, 120, { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveTitle('Library · Sang');
    await expect.poll(async () => (await stage(page).boundingBox())?.x).toBeLessThan(20);
    await page.getByRole('button', { name: 'Back to Friday night' }).click();
    await expect(page).toHaveTitle('The Lantern Keeper · Friday night · Sang');
  });
});
