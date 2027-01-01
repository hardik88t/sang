// biome-ignore-all lint: a throwaway
import { makeFilm } from '../kit/film.ts';
import { box, comeIn, showPeople } from '../kit/room.ts';
import { test } from '../kit/test.ts';
import { putOn, runsPast, wake } from '../kit/watching.ts';
const dir = (m: boolean) => `/tmp/pictures/${m ? 'phone' : 'laptop'}`;
test('setup', async ({ person, isMobile }) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/you/settings');
  const all = page.getByRole('region', { name: 'Your emojis' });
  const tile = all.getByRole('button', { name: '😍', exact: true });
  await tile.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('.sang-setup')!.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => scrollBy(0, -120));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir(isMobile)}-setup.png` });
  const at = await box(tile);
  const hands = await page.context().newCDPSession(page);
  const touch = (type: any, x = 0, y = 0) => hands.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  if (isMobile) {
    await touch('touchStart', at.cx, at.cy);
    await page.waitForTimeout(400);
    for (let i = 1; i < 8; i++) await touch('touchMove', at.cx + i * 14, at.cy + i * 14);
  } else {
    await page.mouse.move(at.cx, at.cy); await page.mouse.down(); await page.mouse.move(at.cx + 100, at.cy + 60, { steps: 6 });
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir(isMobile)}-setup-drag.png` });
});
test('people', async ({ world, person, isMobile }) => {
  test.setTimeout(100_000);
  const way = { delay: 20, jitter: 10 };
  const line = { up: { ...way, kbps: 5_000 }, down: { ...way, kbps: 8_000 } };
  const [asha, ravi, mira] = await Promise.all([person('asha'), person('ravi', { keeps: false, line }), person('mira')]);
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await comeIn(id, asha, ravi, mira);
  await putOn(asha, world.films.add('Long-river.mp4', makeFilm('two heavy minutes').file));
  await runsPast(0.5, page, ravi.page);
  ravi.line.shape = { ...line, down: { ...way, kbps: 900 } };
  await mira.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await showPeople(page);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${dir(isMobile)}-people-1.png` });
  await page.getByText('Weak internet').waitFor({ timeout: 50_000 });
  await page.getByText(/Waiting for/).waitFor({ timeout: 20_000 }).catch(() => {});
  await page.screenshot({ path: `${dir(isMobile)}-people-2.png` });
  if (isMobile) {
    await page.setViewportSize({ width: 839, height: 412 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${dir(isMobile)}-people-side.png` });
  }
});
test('effects', async ({ world, person, isMobile }) => {
  test.setTimeout(100_000);
  const asha = await person('asha');
  const { page } = asha;
  const emojis = ['❄️', '🌧️', '⭐', '💔', '🏏', '😂'];
  await page.addInitScript((e) => localStorage.setItem('sang-reactions', JSON.stringify({ emojis: e })), emojis);
  await comeIn((await asha.makeRoom()).id, asha);
  await putOn(asha, world.films.add('Long-river.mp4', makeFilm('two minutes').file));
  if (isMobile) await page.setViewportSize({ width: 839, height: 412 });
  const close = page.getByRole('button', { name: 'Close, and make the film bigger' });
  if (await close.isVisible()) await close.click();
  const bar = page.getByRole('region', { name: 'Reactions' });
  const names = ['snow', 'rain', 'stars', 'heart', 'cricket'];
  for (const [i, name] of names.entries()) {
    const at = await box(bar.getByRole('button', { name: emojis[i]! }));
    for (let n = 0; n < 4; n++) await page.mouse.click(at.cx, at.cy);
    const waits = name === 'snow' ? [900, 800] : [350, 450, 400];
    for (const [k, ms] of waits.entries()) { await page.waitForTimeout(ms); await page.screenshot({ path: `${dir(isMobile)}-fx-${name}-${k}.png` }); }
    await page.waitForTimeout(4000);
  }
  const at = await box(bar.getByRole('button', { name: '😂' }));
  await page.mouse.move(at.cx, at.cy); await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${dir(isMobile)}-held-1.png` });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir(isMobile)}-held-2.png` });
  await page.mouse.up();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${dir(isMobile)}-held-3.png` });
  await wake(page);
});
