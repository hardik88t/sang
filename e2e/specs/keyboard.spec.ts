// Writing beside the film on a phone held sideways: how to keep the phone's keyboard off the film.
import type { Person } from '../kit/person.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

test.skip(({ isMobile }) => !isMobile, 'A phone only');

const TITLE = 'Keep the keyboard off the film';
/** In a room, the phone on its side, the chat beside the film. */
async function sideways(asha: Person) {
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  // An upright phone has room for its keyboard, under the film.
  await expect(page.getByRole('button', { name: TITLE })).toHaveCount(0);
  await page.setViewportSize({ width: 780, height: 360 });
  await page.getByRole('main').getByRole('button', { name: 'Chat', exact: true }).tap();
  return {
    page,
    help: page.getByRole('button', { name: TITLE }),
    guide: page.getByRole('dialog', { name: TITLE }),
    box: page.getByRole('textbox', { name: 'Chat message' }),
  };
}

test('the guide shows its four steps in order, each with its picture, and closes [Q-417]', async ({ person }) => {
  const { page, help, guide, box } = await sideways(await person('asha'));
  await box.tap();
  await help.tap();
  // The phone's own keyboard is away: the steps need the height.
  await expect(guide).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('TEXTAREA');
  await expect(guide.getByRole('heading', { level: 3 })).toHaveText([
    '1. Tap the four squares',
    '2. Tap Floating',
    '3. Move it onto the chat',
    '4. Push it up a little',
  ]);
  const pictures = await guide.locator('li svg').evaluateAll((all) => all.map((one) => one.innerHTML));
  expect(new Set(pictures).size).toBe(4);
  for (const step of await guide.getByRole('listitem').all()) await expect(step).toBeInViewport({ ratio: 1 });
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(help).toBeVisible();
});

test('it marks the place on the chat, and taps go through the mark [Q-418, Q-419]', async ({ person }) => {
  const { page, help, guide, box } = await sideways(await person('asha'));
  await help.tap();
  await guide.getByRole('button', { name: 'Show me where' }).tap();
  const mark = page.getByText('Fit the letters and the handle in here');
  await expect(mark).toBeVisible();
  await expect(guide).toHaveCount(0);
  // The buttons on the film still work: the mark is there again after a look at the queue.
  const button = (name: RegExp) => page.getByRole('main').getByRole('button', { name });
  await button(/^Queue/).tap();
  await expect(mark).toBeHidden();
  await button(/^Chat/).tap();
  await expect(mark).toBeVisible();
  await box.fill('is it out of the way?');
  await box.press('Enter');
  await expect(page.getByRole('log', { name: 'Chat' }).getByText('is it out of the way?')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).tap();
  await expect(mark).toHaveCount(0);
  await expect(help).toBeVisible();
});
