// The queue and the people close under a finger, as the chat does: aside beside the film, down under it.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { box, comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { openAdd, putOn, wake } from '../kit/watching.ts';

test.skip(({ isMobile }) => !isMobile, 'A phone only');

const SIDE = { width: 839, height: 412 };
// Not as high as most, so that a few films fill the list.
const UPRIGHT = { width: 412, height: 640 };

/** A finger from one place to another, as a phone reports it: the browser may still take it for a scroll. */
async function drag(page: Page, from: [number, number], by: [number, number]) {
  const hands = await page.context().newCDPSession(page);
  const at = (part: number) => [{ x: from[0] + by[0] * part, y: from[1] + by[1] * part }];
  await hands.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 12; i++) {
    await hands.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 12) });
    await page.waitForTimeout(16);
  }
  await hands.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await hands.detach();
}

const panel = (page: Page, name: 'Queue' | 'People') =>
  page.getByRole('complementary', { name: 'Beside the film' }).getByRole('heading', { name });

test('beside the film a swipe to the right closes them, wherever it starts', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await putOn(asha, world.films.add('Tightrope.mp4', makeFilm('two minutes').file));
  await page.setViewportSize(SIDE);
  const main = page.getByRole('main');
  const open = async (name: 'Queue' | 'People') => {
    await expect(async () => {
      if (!(await panel(page, name).isVisible())) {
        await wake(page);
        await main.getByRole('button', { name: name === 'Queue' ? /^Queue/ : /^Tightrope/ }).tap();
      }
      await expect(panel(page, name)).toBeVisible({ timeout: 1000 });
    }).toPass();
    return box(page.getByRole('complementary', { name: 'Beside the film' }));
  };
  for (const name of ['Queue', 'People'] as const)
    for (const part of [0.15, 0.3, 0.8]) {
      const at = await open(name);
      await drag(page, [at.x + at.width * 0.4, at.y + at.height * part], [150, 4]);
      await expect(panel(page, name), `${name}, from ${part} of its height`).toHaveCount(0);
    }
  // Not far enough: it comes back.
  const at = await open('People');
  await drag(page, [at.x + at.width * 0.4, at.y + at.height * 0.5], [20, 0]);
  await expect(panel(page, 'People')).toBeVisible();
});

test('under the film a pull down closes them, and a list that is scrolled scrolls', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await page.setViewportSize(UPRIGHT);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: /^Film night/ }).tap();
  for (const from of ['its head', 'its list'] as const) {
    await expect(panel(page, 'People')).toBeVisible();
    const head = await box(panel(page, 'People'));
    await drag(page, [150, head.cy + (from === 'its head' ? 0 : 120)], [3, 150]);
    await expect(panel(page, 'People'), from).toHaveCount(0);
    if (from === 'its head') await main.getByRole('button', { name: /^Film night/ }).tap();
  }

  const folder = world.drive.folder(`Kettle films ${asha.name}`);
  for (const n of [1, 2, 3, 4, 5, 6, 7]) world.drive.film(`Kettle ${n}.mp4`, makeFilm('one minute'), folder);
  await openAdd(page);
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await sheet.getByRole('searchbox').fill(world.drive.link(folder));
  await sheet.getByRole('button', { name: 'See what’s in it' }).click();
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await expect(sheet).toHaveCount(0);
  const queue = panel(page, 'Queue');
  const row = (n: number) => main.getByRole('listitem').filter({ hasText: `Kettle ${n}` });
  if (!(await queue.isVisible())) await main.getByRole('button', { name: /^Queue/ }).tap();
  await expect(row(7)).toBeAttached();
  const head = await box(queue);
  const list = queue.locator('xpath=../following-sibling::div');
  const scrolled = () => list.evaluate((el) => el.scrollTop);
  // Up: the list scrolls. Down again: it scrolls back, and stays.
  await drag(page, [150, head.cy + 220], [0, -150]);
  await expect.poll(scrolled).toBeGreaterThan(50);
  await drag(page, [150, head.cy + 80], [0, 60]);
  await expect(queue).toBeVisible();
  await list.evaluate((el) => el.scrollTo(0, 0));
  // At its top a pull closes it.
  await drag(page, [150, head.cy + 80], [0, 150]);
  await expect(queue).toHaveCount(0);
  await main.getByRole('button', { name: /^Queue/ }).tap();
  await main.getByRole('button', { name: 'Close queue' }).tap();
  await expect(queue).toHaveCount(0);
});
