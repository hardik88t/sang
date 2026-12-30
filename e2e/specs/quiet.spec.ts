// A browser that gives no sound before the first tap on the page, as phones and laptops do for whoever comes by a link.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { apart, film, plays, putOn, second } from '../kit/watching.ts';
import config from '../playwright.config.ts';

const { launchOptions } = config.use ?? {};
const args = launchOptions?.args?.filter((one) => !one.startsWith('--autoplay-policy')) ?? [];
test.use({
  launchOptions: { ...launchOptions, args },
  // Playwright's pictures of the page count as a tap to the browser, and then nothing is ever asked for.
  trace: { mode: 'on-first-retry', snapshots: false },
});

/** Asha watches it, and ravi comes in by the room's address. */
async function comesLate(asha: Person, ravi: Person, link: string) {
  const { id } = await asha.makeRoom();
  await comeIn(id, asha);
  await putOn(asha, link);
  await ravi.open(`/r/${id}`);
}
/** Asks for the button without Playwright's own ways: to the browser, each of those is a tap on the page. */
async function asksForTap(who: Person) {
  const devtools = await who.context.newCDPSession(who.page);
  const expression = "document.body?.innerText.includes('Tap for sound')";
  await expect
    .poll(async () => (await devtools.send('Runtime.evaluate', { expression, userGesture: false })).result.value)
    .toBe(true);
}
/** In the middle of the film, where anybody would. */
async function tapFilm(page: Page) {
  const box = await page.locator('[data-stage]').boundingBox();
  if (!box) throw new Error('No film on this page');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** What stops a film's pictures or moves it, from now on. */
const breaks = (page: Page) =>
  page.locator('[data-film] video').evaluateHandle((video) => {
    const seen: string[] = [];
    for (const what of ['pause', 'seeking']) video.addEventListener(what, () => seen.push(what));
    return seen;
  });

test('the film plays in step without sound, and the first tap brings the sound and nothing else', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await comesLate(asha, ravi, world.films.add('Harbour.mp4', makeFilm('two minutes').file));
  await asksForTap(ravi);
  await expect.poll(() => second(ravi.page)).toBeGreaterThan(1);
  expect(await film(ravi.page)).toMatchObject({ plays: true, silent: true });
  // A busy phone starts late and catches up within seconds. That isn't the tap's doing.
  const between = async () => (await apart(asha.page, ravi.page, 500)).p95;
  await expect.poll(between).toBeLessThan(80);
  const broke = await breaks(ravi.page);
  await tapFilm(ravi.page);
  await expect.poll(async () => (await film(ravi.page)).silent).toBe(false);
  await expect.poll(between).toBeLessThan(80);
  expect(await broke.jsonValue()).toEqual([]);
  expect([await plays(asha.page), await plays(ravi.page)]).toEqual([true, true]);
});

test('a YouTube video does the same', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { youtube } = world;
  await comesLate(asha, ravi, youtube.link(youtube.video('Paper boats', makeFilm('one minute'))));
  const video = () => {
    const frame = ravi.page.frames().find((one) => one.url().includes('youtube-nocookie'));
    return frame?.evaluate(() => {
      const it = document.querySelector('video');
      return { second: it?.currentTime ?? 0, plays: it?.paused === false, silent: it?.muted };
    });
  };
  await asksForTap(ravi);
  const from = (await video())?.second ?? 0;
  await expect.poll(async () => (await video())?.second).toBeGreaterThan(from + 1);
  expect(await video()).toMatchObject({ plays: true, silent: true });
  await tapFilm(ravi.page);
  await expect.poll(async () => (await video())?.silent).toBe(false);
  expect(await video()).toMatchObject({ plays: true });
});
