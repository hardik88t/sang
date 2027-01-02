// Setting up your own reactions: one list, of which some are on the bar.
import { problemsOn } from '../kit/access.ts';
import { box } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

test('one list: a tap is on or off, a drag moves, the X takes out and the plus adds', async ({ person, isMobile }) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/you/settings');
  const all = page.getByRole('region', { name: 'Your emojis' });
  const tile = (emoji: string) => all.getByRole('button', { name: emoji, exact: true });
  /** The list from its start, those on the bar only or all of them. */
  const order = async (onlyOn = false) => {
    const tiles = await all.locator('[data-place]').evaluateAll((el) =>
      el.map((e) => ({
        at: Number((e as HTMLElement).style.order),
        is: e.textContent,
        on: e.ariaPressed === 'true',
      })),
    );
    return tiles
      .filter(({ on }) => on || !onlyOn)
      .toSorted((a, b) => a.at - b.at)
      .map(({ is }) => is);
  };
  await expect(tile('😂')).toBeVisible();
  const was = await order();
  expect(was.slice(0, 4)).toEqual(['😂', '😍', '😱', '😭']);

  // Off, and on again: it stays where it is.
  await tile('😍').click();
  await expect(tile('😍')).toHaveAttribute('aria-pressed', 'false');
  expect(await order()).toEqual(was);
  expect((await order(true)).slice(0, 2)).toEqual(['😂', '😱']);
  await tile('😍').click();
  await expect(tile('😍')).toHaveAttribute('aria-pressed', 'true');

  /** From one place to another. A finger holds still first: else it scrolls the page. */
  const hands = await page.context().newCDPSession(page);
  const drag = async (emoji: string, to: () => Promise<{ cx: number; cy: number }>, hold = true) => {
    await tile(emoji).scrollIntoViewIfNeeded();
    const from = await box(tile(emoji));
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      hands.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    if (isMobile) {
      await touch('touchStart', from.cx, from.cy);
      if (hold) await page.waitForTimeout(350);
    } else {
      await page.mouse.move(from.cx, from.cy);
      await page.mouse.down();
      await page.mouse.move(from.cx + 10, from.cy);
    }
    const end = await to();
    for (let i = 1; i <= 6; i++) {
      const [x, y] = [from.cx + ((end.cx - from.cx) * i) / 6, from.cy + ((end.cy - from.cy) * i) / 6];
      if (isMobile) await touch('touchMove', x, y);
      else await page.mouse.move(x, y);
      await page.waitForTimeout(20);
    }
    if (isMobile) await touch('touchEnd');
    else await page.mouse.up();
  };
  await drag('😂', () => box(tile('😱')));
  expect((await order()).slice(0, 3)).toEqual(['😍', '😱', '😂']);

  // The X is there only meanwhile, in the place of the plus.
  const out = all.locator('[data-out]');
  await expect(out).toHaveCount(0);
  const last = was.at(-1) ?? '';
  await drag(last, () => box(out));
  await expect(tile(last)).toHaveCount(0);
  await expect(out).toHaveCount(0);
  expect(await order()).toHaveLength(was.length - 1);

  // The plus: each emoji typed there comes at the end, and is on. The box stays open for the next one.
  const plus = all.getByRole('textbox', { name: /^Add emojis/ });
  await plus.click();
  await page.keyboard.insertText('no');
  await expect(page.getByText('Only emojis go in the list')).toBeVisible();
  for (const emoji of ['🦖', '🦕']) {
    await page.keyboard.insertText(emoji);
    await expect(tile(emoji)).toHaveAttribute('aria-pressed', 'true');
    expect((await order()).at(-1)).toBe(emoji);
    await expect(plus).toBeFocused();
  }
  await page.keyboard.insertText('🐳🐙');
  await expect(tile('🐙')).toHaveAttribute('aria-pressed', 'true');
  expect((await order()).slice(-4)).toEqual(['🦖', '🦕', '🐳', '🐙']);
  await page.keyboard.insertText('🦖');
  await expect(page.getByText('🦖 is in the list already')).toBeVisible();
  await expect(tile('🦖')).toHaveCount(1);
  await expect(plus).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(plus).not.toBeFocused();

  // By keys.
  await tile('😱').focus();
  await page.keyboard.press('ArrowLeft');
  expect((await order()).slice(0, 3)).toEqual(['😱', '😍', '😂']);
  await page.keyboard.press('Delete');
  await expect(tile('😱')).toHaveCount(0);
  await expect(tile('😍')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tile('😍')).toHaveAttribute('aria-pressed', 'false');
  expect(await problemsOn(page)).toEqual([]);
  const now = await order();
  await page.reload();
  await expect(tile('😂')).toBeVisible();
  expect(await order()).toEqual(now);
});

test('a finger that moves at once scrolls the page, and moves no emoji', async ({ person, isMobile }) => {
  test.skip(!isMobile, 'A phone only');
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/you/settings');
  const tile = page.getByRole('region', { name: 'Your emojis' }).getByRole('button', { name: '😂', exact: true });
  await tile.scrollIntoViewIfNeeded();
  const from = await box(tile);
  const top = () => page.evaluate(() => scrollY);
  const was = await top();
  const hands = await page.context().newCDPSession(page);
  const by = was > 150 ? 1 : -1;
  await hands.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.cx, y: from.cy }] });
  for (let i = 1; i <= 10; i++) {
    const touchPoints = [{ x: from.cx, y: from.cy + by * i * 14 }];
    await hands.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints });
    await page.waitForTimeout(16);
  }
  await hands.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Math.abs((await top()) - was)).toBeGreaterThan(60);
  await expect(tile).toHaveCSS('order', '0');
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
});
