// An evening without a mouse: everything is reached with Tab, and one always sees where one is.
import type { Locator, Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { expect, test } from '../kit/test.ts';
import { film, plays, second } from '../kit/watching.ts';

test.skip(({ isMobile }) => isMobile, 'A phone has no Tab key');

/** On with Tab until this has the focus. It shows that it has, and nothing lies over it. */
async function reach(page: Page, it: Locator) {
  await it.waitFor();
  const has = () => it.evaluate((el) => el === document.activeElement);
  for (let i = 0; i < 40 && !(await has()); i++) await page.keyboard.press('Tab');
  const { focused, ring, covered } = await it.evaluate((el) => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      focused: el === document.activeElement,
      ring: (outlineStyle !== 'none' && Number.parseFloat(outlineWidth) >= 2) || boxShadow !== 'none',
      covered: !el.contains(top) && !top?.contains(el),
    };
  });
  expect({ focused, ring, covered }, `${it}`).toEqual({ focused: true, ring: true, covered: false });
}

test('makes a room, puts a film on, stops it, writes and leaves, with the keyboard alone', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  const { keyboard } = page;
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  await asha.open('/');
  await reach(page, page.getByRole('main').getByRole('button', { name: 'New room' }).first());
  await keyboard.press('Enter');
  await reach(page, page.getByRole('dialog').getByRole('textbox'));
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type('By the keys');
  await keyboard.press('Enter');
  await expect(page).toHaveURL(/\/r\//);

  await reach(page, button('Paste a link'));
  await keyboard.press('Enter');
  await reach(page, page.getByRole('searchbox', { name: 'Search, or paste a link' }));
  await keyboard.insertText(world.films.add('asha/Harbour.mp4', makeFilm('one minute').file));
  await reach(page, button('Play it now for everyone'));
  await keyboard.press('Enter');
  await expect.poll(() => second(page)).toBeGreaterThan(1);

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await keyboard.press('Space');
  // Right after a pause the film goes to the very picture where the room stopped, and has no second for a moment.
  await expect.poll(async () => !(await plays(page)) && (await second(page))).toBeGreaterThan(1);
  const stood = await second(page);
  await keyboard.press('l');
  await expect.poll(async () => Math.abs((await second(page)) - stood - 10)).toBeLessThan(1);
  await reach(page, page.getByRole('slider', { name: 'Place in the film' }));
  await keyboard.press('Home');
  await expect
    .poll(async () => {
      const { width, second } = await film(page);
      return width > 0 && second;
    })
    .toBe(0);

  const box = page.getByRole('textbox', { name: 'Chat message' });
  await reach(page, box);
  await keyboard.type('look, no mouse');
  await keyboard.press('Enter');
  await expect(page.getByRole('log', { name: 'Chat' }).getByText('look, no mouse')).toBeVisible();
  await expect(box).toBeFocused();

  await reach(page, button('More for By the keys'));
  await keyboard.press('Enter');
  const leave = page.getByRole('menuitem', { name: /^Leave/ });
  await leave.waitFor();
  for (let i = 0; i < 20 && !(await leave.evaluate((el) => el === document.activeElement)); i++)
    await keyboard.press('ArrowDown');
  await keyboard.press('Enter');
  await expect(page).not.toHaveURL(/\/r\//);
});
