// How far apart two screens really are.
//
// The page reports each picture as it goes on screen: its second of the film, from the film file
// itself, and when it was shown.
// All browsers of a test run on one computer, so their clocks are one clock, and the difference is
// what two people would see, not what Sang believes.
import type { Page } from '@playwright/test';

/** One picture: when it was on screen (ms, the computer's clock) and its second of the film. */
export interface Shown {
  at: number;
  second: number;
}

/** Starts reporting, on the film that is on the page now. Call it again after another film starts. */
export async function watchPictures(page: Page): Promise<void> {
  await page.evaluate(() => {
    const film = [...document.querySelectorAll('video')].find((v) => v.videoWidth > 0 && !v.srcObject);
    if (!film) throw new Error('No film on this page');
    const shown: { at: number; second: number }[] = [];
    (window as unknown as { shown: typeof shown }).shown = shown;
    const next = () =>
      film.requestVideoFrameCallback((_now, picture) => {
        shown.push({ at: performance.timeOrigin + picture.expectedDisplayTime, second: picture.mediaTime });
        next();
      });
    next();
  });
}

/** What was shown since the last call. */
export async function takePictures(page: Page): Promise<Shown[]> {
  return page.evaluate(() => (window as unknown as { shown: Shown[] }).shown.splice(0));
}

/** Where a screen was in the film at a moment, or nothing when no picture came for a while. */
function secondAt(shown: Shown[], at: number, speed: number): number | null {
  let low = 0;
  let high = shown.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((shown[middle]?.at ?? Infinity) <= at) low = middle;
    else high = middle - 1;
  }
  const picture = shown[low];
  if (!picture || picture.at > at || at - picture.at > 200) return null;
  return picture.second + ((at - picture.at) / 1000) * speed;
}

/** Milliseconds b is ahead of a, every 50 ms for as long as both were playing. */
export function gaps(a: Shown[], b: Shown[], speed = 1): { at: number; ms: number }[] {
  const from = Math.max(a[0]?.at ?? Infinity, b[0]?.at ?? Infinity);
  const to = Math.min(a.at(-1)?.at ?? 0, b.at(-1)?.at ?? 0);
  const found: { at: number; ms: number }[] = [];
  for (let at = from; at <= to; at += 50) {
    const left = secondAt(a, at, speed);
    const right = secondAt(b, at, speed);
    if (left !== null && right !== null) found.push({ at, ms: (right - left) * 1000 });
  }
  return found;
}

export interface Summary {
  samples: number;
  p50: number;
  p95: number;
  worst: number;
}

/** The size of the gap, whoever is ahead. */
export function summary(found: { ms: number }[]): Summary {
  const sizes = found.map(({ ms }) => Math.abs(ms)).sort((x, y) => x - y);
  const part = (share: number) =>
    Math.round(sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * share))] ?? Number.NaN);
  return { samples: sizes.length, p50: part(0.5), p95: part(0.95), worst: part(1) };
}
