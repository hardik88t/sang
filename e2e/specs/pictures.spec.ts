// biome-ignore-all lint: a throwaway
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { Phone } from '../kit/phone.ts';
import { comeIn } from '../kit/room.ts';
import { test } from '../kit/test.ts';
import { putOn, runsPast, wake } from '../kit/watching.ts';
const ALL = ['😂', '🔦', '🔊', '🔆', '💡', '⏳', '📍', '⏪', '🔖', '🫥', '🗣️'];
test('special', async ({ world, person, isMobile }) => {
  test.setTimeout(90_000);
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const pic = (n: string) => page.screenshot({ path: `/tmp/pictures/${isMobile ? 'phone' : 'laptop'}-${n}.png` });
  if (isMobile) await Phone.around(page, { 'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['torch', 'levels'] } });
  await asha.call(routes.auth.keepEmojis, { on: ALL, list: ALL, had: 3 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await page.getByRole('button', { name: 'Start a call' }).click();
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  await putOn(asha, world.films.add('Lantern.mp4', makeFilm('two minutes').file));
  await runsPast(4, page, ravi.page);
  for (const who of [asha, ravi]) { try { await who.page.getByRole('button', { name: /camera on|Turn on your camera/i }).first().click({ timeout: 1500 }); } catch {} }
  if (isMobile) {
    await page.getByRole('button', { name: 'Reactions', exact: true }).click();
    await page.locator('[data-emoji-row]').getByRole('button', { name: '💡' }).click();
    await page.waitForTimeout(4000);
    await pic('light-upright');
    await wake(page); await page.waitForTimeout(300); await pic('light-upright-awake');
    await page.setViewportSize({ width: 839, height: 412 });
    await page.waitForTimeout(3500);
  }
  const bar = page.getByRole('region', { name: 'Reactions' });
  const tap = (e: string) => bar.getByRole('button', { name: e, exact: true }).click();
  if (!isMobile) { await tap('💡'); await page.mouse.move(5, 5); await page.waitForTimeout(3500); }
  await pic('light');
  await wake(page); await page.waitForTimeout(400); await pic('light-awake');
  await tap('💡');
  await tap('⏳'); await page.waitForTimeout(1100); await pic('downloads');
  await tap('🔖'); await page.waitForTimeout(600); await wake(page); await page.waitForTimeout(500); await pic('mark');
  await page.goto('https://sang.test/you/settings');
  await page.getByRole('region', { name: 'Your emojis' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(600); await pic('setup');
});
