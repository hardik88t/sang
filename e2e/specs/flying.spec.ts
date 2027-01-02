// What flies over the film when people react: small and big ones, and the effects that a run of them sets off.
import type { Locator } from '@playwright/test';
import { circles, closeChat, film, floats, withBar } from '../kit/bar.ts';
import { makeFilm } from '../kit/film.ts';
import { notePassing } from '../kit/passing.ts';
import { box } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { film as playing, putOn } from '../kit/watching.ts';

type Holding = Window & { was?: { px: number; seen: boolean }; buzzes: number };
/**
 * From now on the page lets go by itself as soon as it has grown this far, and notes how big it was then: seen from
 * here, on a busy machine, it's too late. To be called before the press, or it may have grown already.
 */
const willLetGoAt = (emoji: Locator, wanted: number) =>
  emoji.evaluate((el, wanted) => {
    const page = window as unknown as Holding;
    delete page.was;
    const look = () => {
      const held = document.querySelector('.sang-held-emoji');
      const how = held && getComputedStyle(held);
      const px = how ? Number.parseFloat(how.fontSize) * Number.parseFloat(how.scale) : 0;
      if (!held || px < wanted) return void requestAnimationFrame(look);
      const at = held.getBoundingClientRect();
      const seen = at.left >= 0 && at.top >= 0 && at.right <= innerWidth && at.bottom <= innerHeight;
      page.was = { px, seen };
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    };
    requestAnimationFrame(look);
  }, wanted);

test('a tap flies up small; held it grows, and flies as big as it was when let go [Q-447]', async ({
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'With a mouse');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const bar = await withBar(asha, ravi);
  await closeChat(ravi);
  const { flew } = await notePassing(ravi.page);
  await page.evaluate(() => {
    const page = window as unknown as Holding;
    page.buzzes = 0;
    Navigator.prototype.vibrate = () => Boolean(++page.buzzes);
  });
  const buzzes = () => page.evaluate(() => (window as unknown as Holding).buzzes);
  const emoji = bar.getByRole('button', { name: '😱' });
  await emoji.click();
  await expect.poll(flew).toHaveLength(1);
  for (const { size, moves } of await flew()) {
    // Its letters are 30 px times how big it is.
    expect(size).toBeGreaterThanOrEqual(27);
    expect(size).toBeLessThanOrEqual(37);
    expect(moves).not.toEqual([]);
    for (const ms of moves) expect([2650, 2700, 2800, 2900]).toContain(ms);
  }

  const { cx, cy } = await box(emoji);
  const held = page.locator('.sang-held-emoji');
  const most = Math.min(170, (await box(film(page))).height / 2);
  for (const [i, wanted] of [45, 90, 130].entries()) {
    await page.mouse.move(cx, cy);
    await willLetGoAt(emoji, wanted);
    await page.mouse.down();
    await expect.poll(flew).toHaveLength(2 + i);
    await page.mouse.up();
    const was = await page.evaluate(() => (window as unknown as Holding).was);
    const last = (await flew()).at(-1);
    expect(was?.seen).toBe(true);
    expect(last?.seen).toBe('0.7');
    expect(Math.abs((last?.size ?? 0) - (was?.px ?? 0))).toBeLessThan(15);
    await expect(held).toHaveCount(0);
  }
  expect(await buzzes()).toBe(0);

  // As big as it gets it waits, and says so once.
  await page.mouse.down();
  await expect(held).toHaveCSS('scale', '1');
  await expect.poll(buzzes).toBe(1);
  await page.waitForTimeout(500);
  expect((await box(held)).right).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  await page.mouse.up();
  await expect.poll(async () => Math.round((await flew()).at(-1)?.size ?? 0)).toBe(Math.round(most));
  expect(await buzzes()).toBe(1);
  await expect(held).toHaveCount(0);

  // Moved off it, it isn't sent.
  const sent = (await flew()).length;
  await page.mouse.down();
  await expect(held).toHaveCount(1);
  await page.mouse.move(cx - 90, cy, { steps: 3 });
  await expect(held).toHaveCount(0);
  await page.mouse.up();
  await emoji.click();
  await expect.poll(flew).toHaveLength(sent + 1);
});

/** As fast as a finger taps. `click` looks each time whether the button stands still, and a run has 1.6 seconds. */
async function tapFast(emoji: Locator, times: number) {
  const { cx, cy } = await box(emoji);
  for (let i = 0; i < times; i++) await emoji.page().mouse.click(cx, cy);
}

// What sets each effect off, and what is seen of it on the other's film.
const EFFECTS: { name: string; emoji: string; taps: number; shows: string }[] = [
  { name: 'hearts gather in a bubble', emoji: '❤️', taps: 5, shows: '.sang-fx-bubble' },
  { name: 'fire along the edge', emoji: '🔥', taps: 5, shows: '.sang-fx-flame' },
  { name: 'popcorn', emoji: '🍿', taps: 3, shows: '.sang-fx-kernel' },
  { name: 'confetti', emoji: '🎉', taps: 3, shows: '.sang-fx-confetti' },
  { name: 'kisses at the sides', emoji: '💋', taps: 3, shows: '.sang-fx-emoji:text("💋")' },
  { name: 'a ghost floats across', emoji: '💀', taps: 3, shows: '.sang-fx-emoji:text("💀")' },
  { name: 'snow', emoji: '❄️', taps: 3, shows: '.sang-fx-flake' },
  { name: 'rain', emoji: '🌧️', taps: 3, shows: '.sang-fx-rain' },
  { name: 'stars fall', emoji: '⭐', taps: 3, shows: '.sang-fx-star' },
  { name: 'a heart breaks in two', emoji: '💔', taps: 3, shows: '.sang-fx-emoji:text("💔")' },
  { name: 'a ball is hit across', emoji: '🏏', taps: 3, shows: '.sang-fx-ball' },
  { name: 'it gets dark for a shock', emoji: '😱', taps: 2, shows: '.sang-fx-dim' },
];
test('a run of reactions has its effect, one alone has none, and it all goes by itself', async ({
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'The same on both');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  // Not all of them are on a new bar.
  await asha.page.addInitScript(
    (emojis) => localStorage.setItem('sang-reactions', JSON.stringify({ emojis })),
    EFFECTS.map(({ emoji }) => emoji),
  );
  const bar = await withBar(asha, ravi);
  for (const { name, emoji, taps, shows } of EFFECTS)
    await test.step(name, async () => {
      const button = bar.getByRole('button', { name: emoji });
      await button.click();
      await expect(floats(ravi.page).filter({ hasText: emoji })).toHaveCount(1);
      await expect(film(ravi.page).locator(shows)).toHaveCount(0);
      await tapFast(button, taps);
      await expect(film(ravi.page).locator(shows).first()).toBeAttached();
    });
  await expect(film(ravi.page).locator('.sang-moments-stage > *')).toHaveCount(0);
  await expect(floats(ravi.page)).toHaveCount(0);
});

test('reactions that arrive in one instant, after a moment without a line, still go up one after the other', async ({
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'The same on both');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const bar = await withBar(asha, ravi);
  await closeChat(ravi);
  const { flew } = await notePassing(ravi.page);
  ravi.line.set('silent');
  for (const emoji of ['😂', '😍', '😱', '😭', '❤️', '😂']) {
    await bar.getByRole('button', { name: emoji }).click();
    await asha.page.waitForTimeout(150);
  }
  expect(await flew()).toEqual([]);
  // How far apart they are at most, one from the next by height, while all of them are seen.
  const apart = ravi.page.evaluate(
    () =>
      new Promise<number>((done) => {
        let least = 0;
        const look = () => {
          const all = [...document.querySelectorAll<HTMLElement>('.sang-float')];
          const seen = all.filter((el) => Number(getComputedStyle(el).opacity) > 0.3);
          const tops = seen.map((el) => el.getBoundingClientRect().bottom).toSorted((a, b) => a - b);
          if (seen.length > 2) least = Math.max(least, (tops.at(-1) ?? 0) - (tops[0] ?? 0));
          if (all.length || !least) requestAnimationFrame(look);
          else done(least);
        };
        look();
      }),
  );
  ravi.line.set('open');
  await expect.poll(flew).toHaveLength(6);
  expect(await apart).toBeGreaterThan(60);
});

test('the same from everyone at once bursts, and circles clap along', async ({ person, isMobile }) => {
  test.skip(isMobile, 'The same on both');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const bar = await withBar(asha, ravi);
  const ravis = await closeChat(ravi);
  const both = (emoji: string) => [bar, ravis].map((one) => one.getByRole('button', { name: emoji }));
  const [hers, his] = both('👀');
  await hers?.click();
  await his?.click();
  // One big one first, and many flying out of it.
  await expect(film(asha.page).locator('.sang-fx-emoji').nth(20)).toBeAttached();

  for (const { page } of [asha, ravi]) {
    await page.getByRole('button', { name: /^(Start a call|Join the call)/ }).click();
    await expect(circles(page)).not.toHaveCount(0);
  }
  await expect(circles(ravi.page)).toHaveCount(2);
  const { moved } = await notePassing(ravi.page);
  await tapFast(bar.getByRole('button', { name: '👏' }), 5);
  // Each hops twice.
  await expect.poll(() => moved(circles(ravi.page).last(), 420)).toBe(2);
});

test('six laughs from more than one person shake the picture', async ({ world, person, isMobile }) => {
  test.skip(isMobile, 'The same on both');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const bar = await withBar(asha, ravi);
  const ravis = await closeChat(ravi);
  await putOn(ravi, world.films.add('Custard-pie.mp4', makeFilm('one minute').file));
  await expect.poll(async () => (await playing(asha.page)).plays).toBe(true);
  const { flew, moved } = await notePassing(asha.page);
  const shakes = () => moved(asha.page.locator('[data-film]'), 520);
  const laugh = (of: Locator) => of.getByRole('button', { name: '😂' });
  await tapFast(laugh(bar), 5);
  await expect.poll(flew).toHaveLength(5);
  expect(await shakes()).toBe(0);
  await tapFast(laugh(ravis), 1);
  await expect.poll(shakes).toBe(1);
  // And it lies where it lay.
  await expect(asha.page.locator('[data-film]')).toHaveCSS('transform', 'none');
});
