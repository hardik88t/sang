// A finger that stays on an emoji, or on anything else one presses, selects nothing. A message's words it does.
import type { Locator, Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { box, comeIn, reactions } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { putOn, wake } from '../kit/watching.ts';

test.skip(({ isMobile }) => !isMobile, 'A phone only');

const UPRIGHT = { width: 412, height: 839 };
const SIDE = { width: 839, height: 412 };

/** Whether a finger that stays there could select words. The browsers of the tests select nothing under a held finger
    themselves, as a phone's does, so this asks what the phone's goes by. */
const selects = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
        const how = getComputedStyle(el).userSelect;
        if (how !== 'auto') return how !== 'none';
      }
      return true;
    },
    [x, y] as const,
  );
/** On it, and just past its right edge, where another one or nothing at all lies. */
async function nothingAt(page: Page, what: Locator, name: string) {
  const at = await box(what);
  expect(await selects(page, at.cx, at.cy), name).toBe(false);
  expect(await selects(page, at.right + 1.5, at.cy), `beside ${name}`).toBe(false);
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
    await page.waitForTimeout(800);
    const at = await box(words);
    await page.screenshot({ path: `/tmp/pictures/held-${where.slice(0, 2)}.png` });
    console.info(where, JSON.stringify(at), await page.evaluate(([x, y]) => { const out = []; for (let el = document.elementFromPoint(x!, y!); el; el = el.parentElement) out.push(`${el.tagName}.${el.className} ${getComputedStyle(el).userSelect}`); return out.slice(0, 6).join(' < '); }, [at.x + 12, at.cy]));
    await expect(words).toBeVisible();
    // The chat may still be on its way in.
    await expect(async () => {
      const at = await box(words);
      expect(await selects(page, at.x + 12, at.cy), `${where}: a message`).toBe(true);
    }).toPass({ timeout: 5000 });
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
  await nothingAt(page, main.getByText('Only you here'), 'upright: who is here');
  const typing = await box(write);
  expect(await selects(page, typing.cx, typing.cy), 'what one writes').toBe(true);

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
