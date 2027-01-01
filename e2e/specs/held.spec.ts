// A finger that stays on an emoji, or on anything else one presses, selects nothing. A message's words it does.
import type { Locator, Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { box, comeIn, reactions } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { putOn, wake } from '../kit/watching.ts';

test.skip(({ isMobile }) => !isMobile, 'A phone only');
test.slow(); // it holds still a lot

const UPRIGHT = { width: 412, height: 839 };
const SIDE = { width: 839, height: 412 };

/** What is selected after a finger stayed there for as long as a phone needs to select a word. */
async function held(page: Page, x: number, y: number) {
  const hands = await page.context().newCDPSession(page);
  await page.evaluate(() => getSelection()?.removeAllRanges());
  await hands.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(900);
  const words = await page.evaluate(() => getSelection()?.toString() ?? '');
  await hands.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await hands.detach();
  return words;
}
const onIt = async (page: Page, what: Locator) => {
  const at = await box(what);
  return held(page, at.cx, at.cy);
};
/** On it, and just past its right edge, where another one or nothing at all lies. */
async function nothingAt(page: Page, what: Locator, name: string) {
  const at = await box(what);
  expect(await held(page, at.cx, at.cy), name).toBe('');
  expect(await held(page, at.right + 1.5, at.cy), `beside ${name}`).toBe('');
}

test('a finger that stays on an emoji or a button selects nothing, and on a message its words', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  const main = page.getByRole('main');
  const write = main.getByRole('textbox', { name: 'Chat message' });
  await write.fill('kettle 🎉 on');
  await write.press('Enter');
  const message = main.getByRole('log').getByRole('listitem').filter({ hasText: 'kettle' });
  const smiley = message.getByRole('button', { name: 'React to this message' });
  const choices = message.getByRole('group', { name: 'Pick a reaction' });
  const words = message.getByText('kettle 🎉 on');

  const chat = async (where: string) => {
    // Proof that a hold selects here at all, and that a message can still be copied.
    const at = await box(words);
    expect(await held(page, at.x + 12, at.cy), `${where}: a message`).toContain('kettle');
    await nothingAt(page, smiley, `${where}: the smiley`);
    await smiley.tap();
    await expect(choices).toBeVisible();
    await nothingAt(page, choices.getByRole('button').first(), `${where}: an emoji to pick`);
    await page.keyboard.press('Escape');
    await nothingAt(page, message.getByRole('button', { name: /^😂 from/ }), `${where}: a reaction`);
  };
  await smiley.tap();
  await choices.getByRole('button', { name: '😂' }).tap();
  await expect(message.getByRole('button', { name: /^😂 from/ })).toBeVisible();

  const row = await reactions(page, true);
  await nothingAt(page, row.getByRole('button', { name: '😂' }), 'upright: the row');
  await chat('upright');
  expect(await onIt(page, main.getByText('Only you here')), 'upright: who is here').toBe('');

  await putOn(asha, world.films.add('Tightrope.mp4', makeFilm('two minutes').file));
  await page.setViewportSize(SIDE);
  const bar = await reactions(page, false);
  await nothingAt(page, bar.getByRole('button', { name: '😂' }), 'on its side: the bar');
  await wake(page);
  await main.getByRole('button', { name: 'Chat', exact: true }).tap();
  await chat('on its side');
  await wake(page);
  await nothingAt(page, main.getByRole('button', { name: 'Film settings' }), 'on its side: a button on the film');
  await nothingAt(page, main.getByRole('button', { name: /^Tightrope/ }), 'on its side: the film’s title');

  await page.setViewportSize(UPRIGHT);
  await wake(page);
  await main.getByRole('button', { name: 'Fullscreen' }).tap();
  await wake(page);
  await main.getByRole('button', { name: 'Chat', exact: true }).tap();
  await chat('upright, all of the screen');
});

test('setting up the reactions bar, a finger that stays selects nothing', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/you/settings');
  const which = page.getByRole('group', { name: 'Which ones are on it' }).getByRole('button', { name: '😍' });
  await which.scrollIntoViewIfNeeded();
  await nothingAt(page, which, 'one to choose');
  await nothingAt(page, page.getByRole('region', { name: 'Your reactions bar' }).getByRole('button').nth(1), 'a tile');
});
