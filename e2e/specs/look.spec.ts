// What was made by hand looks and moves as it always did: the call's circles, the reactions and their effects.
// The numbers are those of the first Sang, on its page of 14 px. Change one here only with a reason.
import type { Locator, Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { notePassing } from '../kit/passing.ts';
import type { Person } from '../kit/person.ts';
import { box, comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { film as playing, putOn, shows } from '../kit/watching.ts';

const film = (page: Page) => page.locator('[data-stage]');
/** The ring around a circle: the first of its shadows. */
const ring = (circle: Locator) =>
  circle
    .locator('button')
    .first()
    .evaluate((el) => getComputedStyle(el).boxShadow.replace(/^(rgba?\([^)]*\)) 0px 0px 0px ([\d.]+px).*$/, '$1 $2'));
/** The circles as they stand, from left to right. */
const circles = (page: Page) => page.locator('[data-call-circle]');

async function inCall(...people: [Person, ...Person[]]) {
  const { id } = await people[0].makeRoom();
  await comeIn(id, ...people);
  for (const { page } of people) await page.getByRole('button', { name: /^(Start a call|Join the call)/ }).click();
  for (const { page } of people) {
    await expect(circles(page)).toHaveCount(people.length);
    await expect(circles(page).locator('[data-connecting]')).toHaveCount(0);
  }
}

test('circles hang in a row from the film’s corner, see-through, you last', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await inCall(asha, ravi);
  const { page } = asha;
  const at = await box(film(page));
  const [theirs, mine] = [await box(circles(page).first()), await box(circles(page).last())];
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const usual = Math.round(Math.min(96, Math.max(60, 0.14 * Math.min(width, height))));
  expect(mine).toMatchObject({ width: usual, height: usual });
  expect(at.right - mine.right).toBeCloseTo(12, 0);
  expect(mine.y - at.y).toBeCloseTo(12, 0);
  expect(mine.x - theirs.right).toBeCloseTo(10, 0);
  await expect(
    circles(page)
      .first()
      .getByRole('button', { name: new RegExp(`^${ravi.name}`) }),
  ).toBeVisible();

  await page.mouse.move(at.x + 5, at.bottom - 5);
  await expect(circles(page).last()).toHaveCSS('opacity', '0.55');
  await expect.poll(() => ring(circles(page).last())).toBe('rgba(255, 255, 255, 0.25) 2px');
  // The test's microphone beeps, so everybody speaks now and then.
  await expect.poll(() => ring(circles(page).first()), { intervals: [50] }).toBe('rgb(43, 166, 64) 2.5px');
});

test('a picked circle: a coral ring and three buttons at its edge', async ({ person, isMobile }) => {
  const asha = await person('asha');
  await inCall(asha);
  const { page } = asha;
  const mine = circles(page).last();
  await mine.click();
  await expect(mine).toHaveCSS('opacity', '1');
  await expect.poll(() => ring(mine)).toBe('rgb(255, 122, 89) 2.5px');
  const at = await box(mine);
  const size = await box(mine.getByRole('button', { name: 'Resize your circle' }));
  const mic = await box(mine.getByRole('button', { name: 'Mute yourself' }));
  const cam = await box(mine.getByRole('button', { name: 'Turn your camera on' }));
  for (const one of [size, mic, cam]) expect(one).toMatchObject({ width: 24.5, height: 24.5 });
  expect(size.right - at.right).toBeCloseTo(7, 1);
  expect(size.bottom - at.bottom).toBeCloseTo(7, 1);
  expect(at.x - mic.x).toBeCloseTo(7, 1);
  expect(mic.bottom - at.bottom).toBeCloseTo(7, 1);
  expect(cam.right - at.right).toBeCloseTo(7, 1);
  expect(at.y - cam.y).toBeCloseTo(7, 1);
  const face = { position: { x: 30, y: 30 } };
  await mine.click(face);
  await expect(mine.getByRole('button')).toHaveCount(1);
  // A mouse still lies on it. A finger has gone, though the browser says it hovers there until the next tap.
  await expect(mine).toHaveCSS('opacity', isMobile ? '0.55' : '1');
  await mine.click(face);
  await expect(mine.getByRole('button')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(mine.getByRole('button')).toHaveCount(1);
});

test('circles go anywhere, in any size, and are there after loading again', async ({ person, isMobile }) => {
  test.skip(isMobile, 'With a mouse');
  const asha = await person('asha');
  await inCall(asha);
  const { page } = asha;
  const mine = circles(page).last();
  const was = await box(mine);
  await page.mouse.move(was.cx, was.cy);
  await page.mouse.down();
  await page.mouse.move(was.cx - 300, was.cy + 200, { steps: 5 });
  await expect(mine).toHaveCSS('scale', '1.03');
  await page.mouse.up();
  await expect(mine).toHaveCSS('scale', 'none');
  const moved = await box(mine);
  expect([moved.cx - was.cx, moved.cy - was.cy].map(Math.round)).toEqual([-300, 200]);

  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await box(mine)).width).toBe(was.width + 10);
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await box(mine)).width).toBe(was.width);

  await mine.click();
  const corner = await box(mine.getByRole('button', { name: 'Resize your circle' }));
  await page.mouse.move(corner.cx, corner.cy);
  await page.mouse.down();
  await page.mouse.move(corner.cx + 400, corner.cy + 200, { steps: 5 });
  await expect.poll(async () => (await box(mine)).width).toBe(180);
  await page.mouse.move(moved.cx + 1, moved.cy + 1, { steps: 5 });
  await expect.poll(async () => (await box(mine)).width).toBe(48);
  await page.mouse.up();

  await page.reload();
  await page.getByRole('button', { name: /^(Start a call|Join the call)/ }).click();
  await expect(mine).toBeVisible();
  const again = await box(mine);
  expect(again.width).toBe(48);
  expect([again.cx - moved.cx, again.cy - moved.cy].map(Math.round)).toEqual([0, 0]);
});

test('holding your own circle while muted talks, until you let go', async ({ person, isMobile }) => {
  test.skip(isMobile, 'With a mouse');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await inCall(asha, ravi);
  const { page } = asha;
  const mine = circles(page).last();
  const seen = circles(ravi.page).first().getByRole('button');
  await mine.click();
  await mine.getByRole('button', { name: 'Mute yourself' }).click();
  await page.keyboard.press('Escape');
  await expect(seen).toHaveAccessibleName(/mic off/);
  const { cx, cy } = await box(mine);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await expect.poll(() => ring(mine)).toBe('rgba(103, 213, 224, 0.8) 2px');
  await expect(seen).toHaveAccessibleName(/mic on/);
  await page.mouse.move(cx + 20, cy, { steps: 4 }); // a wiggle is still a hold
  await expect.poll(() => ring(mine)).toBe('rgba(103, 213, 224, 0.8) 2px');
  await page.mouse.up();
  await expect(seen).toHaveAccessibleName(/mic off/);
  const after = await box(mine);
  expect([after.cx, after.cy]).toEqual([cx, cy]);
});

/** With the whole film for the bar: the chat is closed. */
async function withBar(who: Person, ...others: Person[]) {
  const { id } = await who.makeRoom();
  await comeIn(id, who, ...others);
  return closeChat(who);
}
async function closeChat({ page }: Person) {
  await page.getByRole('button', { name: 'Close, and make the film bigger' }).click();
  const bar = page.getByRole('region', { name: 'Reactions' });
  await expect(bar).toBeVisible();
  return bar;
}

test('the emoji bar: its place and sizes, and it snaps to an edge or floats', async ({ person, isMobile }) => {
  test.skip(isMobile, 'An upright phone has none');
  const asha = await person('asha');
  const { page } = asha;
  const bar = await withBar(asha);
  await expect(bar).toHaveCSS('transform', 'none');
  const at = await box(film(page));
  const right = await box(bar);
  expect(at.right - right.right).toBeCloseTo(8.75, 1);
  expect(right.cy - at.cy).toBeCloseTo(0, 0);
  const emoji = bar.getByRole('button', { name: '😂' });
  expect(await box(emoji)).toMatchObject({ width: 31.5, height: 31.5 });
  await expect(emoji).toHaveCSS('font-size', '17.5px');
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.4)');
  await expect(bar).toHaveCSS('box-shadow', /25px -5px/);

  const handle = bar.getByRole('button', { name: /^Move the reactions bar/ });
  const drag = async (x: number, y: number) => {
    const from = await box(handle);
    await page.mouse.move(from.cx, from.cy);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 6 });
  };
  await drag(at.x + 30, at.cy);
  await expect(page.getByText('Attach left')).toBeVisible();
  await expect(bar).toHaveCSS('transform', 'matrix(1.03, 0, 0, 1.03, 0, 0)');
  await page.mouse.up();
  await expect.poll(async () => (await box(bar)).x - at.x).toBeCloseTo(8.75, 1);
  await drag(at.cx - 100, at.cy - 60);
  await expect(page.getByText(/^Attach/)).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(async () => (await box(bar)).width).toBeGreaterThan((await box(bar)).height);
  await expect(bar).toHaveCSS('transform', 'none');
  const there = await box(bar);
  await page.reload();
  await closeChat(asha);
  await expect.poll(async () => Math.round((await box(bar)).x - there.x)).toBe(0);
});

test('a button on the film puts the emoji bar away, and it stays away until it’s asked for', async ({
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'An upright phone has none');
  const asha = await person('asha');
  const { page } = asha;
  const bar = await withBar(asha);
  await page.getByRole('button', { name: 'Hide the reactions bar' }).click();
  await expect(bar).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Close, and make the film bigger' }).click();
  await page.getByRole('button', { name: 'Show the reactions bar' }).click();
  await expect(bar).toBeVisible();
});

test('the emoji bar stays when the chat opens, and pressing it doesn’t bring the controls', async ({
  world,
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'With a mouse');
  const asha = await person('asha');
  const { page } = asha;
  const bar = await withBar(asha);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Chat message' })).toBeVisible();
  await expect(bar).toBeVisible();
  await putOn(asha, world.films.add('Tightrope.mp4', makeFilm('two minutes').file));
  const settings = page.getByRole('main').getByRole('button', { name: 'Film settings' });
  const emoji = bar.getByRole('button', { name: '😂' });
  await emoji.hover();
  await expect.poll(() => shows(settings)).toBe(false);
  await emoji.click();
  await expect(floats(page).filter({ hasText: '😂' })).toHaveCount(1);
  expect(await shows(settings)).toBe(false);
});

const floats = (page: Page) => film(page).locator('.sang-float');

/**
 * From now on the page lets go by itself as soon as it has grown this far: seen from here, on a busy machine, it's too
 * late. To be called before the press, or it may have grown already.
 */
const willLetGoAt = (emoji: Locator, scale: number) =>
  emoji.evaluate((el, wanted) => {
    const look = new MutationObserver(() => {
      if (document.querySelector<HTMLElement>('.sang-held-emoji')?.style.scale !== wanted) return;
      look.disconnect();
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    look.observe(document.body, { childList: true, subtree: true, attributes: true });
  }, String(scale));

test('a tap flies up small; held it grows under the finger, and flies big, then huge [Q-447]', async ({
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'With a mouse');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const bar = await withBar(asha, ravi);
  const { flew } = await notePassing(ravi.page);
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
  for (const [scale, size] of [
    [1.7, 60],
    [2.6, 102],
  ] as const) {
    await page.mouse.move(cx, cy);
    await willLetGoAt(emoji, scale);
    await page.mouse.down();
    await expect.poll(async () => (await flew()).at(-1)).toMatchObject({ size, seen: '0.7' });
    await page.mouse.up();
    await expect(held).toHaveCount(0);
  }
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
  { name: 'it gets dark for a shock', emoji: '😱', taps: 2, shows: '.sang-fx-dim' },
];
test('a run of reactions has its effect, one alone has none, and it all goes by itself', async ({
  person,
  isMobile,
}) => {
  test.skip(isMobile, 'The same on both');
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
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

test('in the dark theme light fills the bars beside the picture, or lies around the film [Q-441, Q-416]', async ({
  world,
  person,
  isMobile,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await page.emulateMedia({ colorScheme: 'dark' });
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, world.films.add('Lamplight.mp4', makeFilm(isMobile ? 'one minute' : 'one narrow minute').file));
  await expect.poll(async () => (await playing(page)).plays).toBe(true);
  const lights = film(page).locator('.sang-light');
  if (isMobile) {
    // An upright phone gives the film a box of its own shape.
    await expect(film(page)).toHaveCSS('box-shadow', /rgba\(255, 255, 255, 0\.2\) 0px 0px 36px 4px/);
    await expect(lights).toHaveCount(0);
  } else {
    await expect(lights).toHaveCount(2);
    const at = await box(film(page));
    const wide = (at.width - (at.height * 4) / 3) / 2;
    const [left, right] = [await box(lights.first()), await box(lights.last())];
    expect(left.width).toBeCloseTo(wide, -0.5);
    expect(left.x).toBeCloseTo(at.x, 0);
    expect(right.right).toBeCloseTo(at.right, 0);
    expect(right.width).toBeCloseTo(wide, -0.5);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(lights.filter({ visible: true })).toHaveCount(0);
  await expect(film(page)).toHaveCSS('box-shadow', 'none');
});
