// biome-ignore-all lint: a throwaway
import { makeFilm } from '../kit/film.ts';
import { box, comeIn, showPeople } from '../kit/room.ts';
import { test } from '../kit/test.ts';
import { putOn, runsPast, wake } from '../kit/watching.ts';
const dir = (m: boolean) => `/tmp/pictures/${m ? 'phone' : 'laptop'}`;
test('people', async ({ world, person, isMobile }) => {
  test.setTimeout(100_000);
  const way = { delay: 20, jitter: 10 };
  const line = { up: { ...way, kbps: 5_000 }, down: { ...way, kbps: 8_000 } };
  const [asha, ravi, mira] = await Promise.all([person('asha'), person('ravi', { keeps: false, line }), person('mira')]);
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await comeIn(id, asha, ravi, mira);
  await showPeople(page);
  await putOn(asha, world.films.add('Long-river.mp4', makeFilm('two heavy minutes').file));
  await runsPast(0.5, page, ravi.page);
  ravi.line.shape = { ...line, down: { ...way, kbps: 900 } };
  await mira.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${dir(isMobile)}-people-1.png` });
  await page.getByText('Weak internet', { exact: true }).waitFor({ timeout: 50_000 });
  await page.getByText(/Waiting for/).waitFor({ timeout: 20_000 }).catch(() => {});
  await page.screenshot({ path: `${dir(isMobile)}-people-2.png` });
  if (isMobile) {
    await page.setViewportSize({ width: 839, height: 412 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${dir(isMobile)}-people-side.png` });
  }
});
