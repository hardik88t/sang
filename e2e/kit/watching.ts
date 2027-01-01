// A film in a room, as the people in it see it.
import { expect, type Locator, type Page } from '@playwright/test';
import { gaps, summary, takePictures, watchPictures } from '../measure/instep.ts';
import { problemsOn } from './access.ts';
import type { Person } from './person.ts';

/** What the film itself is doing on this page. */
export const film = (page: Page) =>
  page.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>('[data-film] video');
    // Before the film is there, a player may already say where it will start.
    return video && video.readyState > 1
      ? {
          second: video.currentTime,
          plays: !video.paused,
          silent: video.muted,
          width: video.videoWidth,
          // Chromium's own count. A film whose sound it can't play stays at 0.
          sound: (video as { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount ?? 0,
        }
      : { second: 0, plays: false, silent: true, width: 0, sound: 0 };
  });
export const second = async (page: Page) => (await film(page)).second;
export const plays = async (page: Page) => (await film(page)).plays;
/**
 * The film is on and past this second, on all of these pages. To be asked after they were opened, or the film was put
 * on: each step gets its own wait, because one alone was too short for all of them on a busy machine.
 */
export async function runsPast(from: number, ...pages: Page[]) {
  for (const page of pages) {
    await page.locator('[data-film] video').waitFor({ state: 'attached' });
    await expect.poll(() => plays(page)).toBe(true);
    await expect.poll(() => second(page)).toBeGreaterThan(from);
  }
}

/** Opens a menu's line, or the button for it: a menu on a laptop, a sheet on a phone. */
export async function choose(page: Page, name: string | RegExp) {
  const line = page.getByRole('menuitem', { name }).or(page.getByRole('button', { name }));
  // The menu before may still be on its way out.
  await expect(line).toHaveCount(1);
  await line.click();
}
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search, or paste a link' });

/** Pastes a link into the room and plays it for everyone. */
export async function putOn({ page }: Person, link: string) {
  if (!(await search(page).isVisible())) await openAdd(page);
  await search(page).fill(link);
  await page.getByRole('button', { name: 'Play it now for everyone' }).click();
  // Until it's gone, whoever opens it next finds this one, on its way out.
  await search(page).waitFor({ state: 'hidden' });
}
/** Pastes a link and puts it at the end of the queue. */
export async function addToQueue({ page }: Person, link: string) {
  if (!(await search(page).isVisible())) await openAdd(page);
  await search(page).fill(link);
  await page.getByRole('button', { name: 'Add it to the queue', exact: true }).click();
}
export async function openAdd(page: Page) {
  // First the room says what's on: perhaps nothing.
  await page.locator('[data-film]:not([aria-busy])').waitFor({ state: 'attached' });
  const first = page.getByRole('button', { name: 'Paste a link' });
  if (await first.isVisible()) return first.click();
  await page.getByRole('main').getByRole('button', { name: /^More/ }).first().click();
  await choose(page, 'Add videos to the queue');
}

/** The controls in sight: with a finger on a phone, a moving mouse on a laptop. */
export async function wake(page: Page) {
  const button = page.getByRole('main').getByRole('button', { name: 'Film settings' });
  const box = await page.locator('[data-stage]').boundingBox();
  if (!box) throw new Error('No film on this page');
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 4 };
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    await button.waitFor({ state: 'attached' }); // it comes with the film
    if (!(await shows(button))) return page.touchscreen.tap(at.x, at.y);
    // They may be about to go, or going, and then a touch would only bring them back. With the focus their time
    // starts anew; another tap on the film would send them away.
    return button.evaluate((el) => {
      el.blur();
      el.focus();
    });
  }
  // Also when they show, for the same reason.
  await page.mouse.move(at.x, at.y);
  await page.mouse.move(at.x + 5, at.y);
}
/** Seen, and not only there: controls that went away are still in the page. */
export const shows = (it: Locator) =>
  it.evaluate((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }), undefined, {
    timeout: 1_000,
  });

/** What's wrong with a page that has a film on it, once nothing fades any more. The film's line is as thin as it looks
    on an upright phone: the whole film can be pulled instead. */
export async function filmProblems(page: Page) {
  await settled(page);
  return (await problemsOn(page)).filter(({ where }) => !/"Place in the film" \d+×24$/.test(where));
}

/** Nothing is on its way any more: what fades in is hard to read until it's there. */
export const settled = (page: Page) =>
  page.evaluate(async () => {
    const moving = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.allSettled(moving.map((a) => a.finished));
  });

/** Milliseconds between two people's pictures, while both watch for `ms`. */
export async function apart(a: Page, b: Page, ms = 1_000) {
  await Promise.all([watchPictures(a), watchPictures(b)]);
  await a.waitForTimeout(ms);
  const [one, two] = await Promise.all([takePictures(a), takePictures(b)]);
  return summary(gaps(one, two));
}

/** The film's line, which is where in it they are. */
export const line = (page: Page) => page.getByRole('slider', { name: 'Place in the film' });
async function onLine(page: Page, part: number) {
  const box = await line(page).boundingBox();
  if (!box) throw new Error('No line');
  return { x: box.x + box.width * part, y: box.y + box.height / 2 };
}
/** With a mouse, at a place on the film's line, from 0 to 1. */
export async function pointAtLine(page: Page, part: number) {
  const at = await onLine(page, part);
  await page.mouse.move(at.x, at.y);
}
/** At a place on the film's line, from 0 to 1. */
export async function pressLine(page: Page, part: number) {
  const at = await onLine(page, part);
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}
