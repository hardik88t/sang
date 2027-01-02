// The emojis that do something: tapped they do it, held they're sent like any other.
import { routes } from '@sang/protocol';
import { circles, film, floats } from '../kit/bar.ts';
import { makeFilm } from '../kit/film.ts';
import { Phone } from '../kit/phone.ts';
import { box, comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { line, putOn, runsPast, second, settled, wake } from '../kit/watching.ts';

const SIDE = { width: 839, height: 412 };
const ALL = ['😂', '🔦', '🔉', '🔊', '🔅', '🔆', '💡', '⏳', '📍', '⏪', '🔖', '🫥', '🗣️'];
const mine = { on: ALL, list: ALL, had: 3 };

test('a tap on one of them acts on this phone only, and a hold sends it', async ({ world, person, isMobile }) => {
  test.setTimeout(60_000);
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const phone = await Phone.around(page, {
    'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['torch', 'levels'] },
    'device.torch': { on: true },
  });
  await asha.call(routes.auth.keepEmojis, mine);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  await page.getByRole('button', { name: 'Start a call' }).click();
  await expect(circles(page)).toHaveCount(1);
  await ravi.page.getByRole('button', { name: /^Join the call/ }).click();
  await expect(circles(page)).toHaveCount(2);
  if (isMobile) await page.setViewportSize(SIDE);
  await putOn(asha, world.films.add('Lantern.mp4', makeFilm('two minutes').file));
  await runsPast(1, page, ravi.page);
  const bar = page.getByRole('region', { name: 'Reactions' });
  const tap = (emoji: string) => bar.getByRole('button', { name: emoji, exact: true }).click();

  await tap('🔦');
  await expect.poll(() => phone.asked('device.torch')).toBeTruthy();
  await tap('🔉');
  await expect.poll(() => phone.asked('device.volume')).toEqual({ by: -1 });
  await tap('🔆');
  await expect.poll(() => phone.asked('device.brightness')).toEqual({ by: 1 });

  const ring = '.sang-face-ring';
  await tap('💡');
  await expect(page.locator(ring)).toBeVisible();
  await expect.poll(() => phone.asked('device.bright')).toEqual({ on: true });
  await tap('💡');
  await expect(page.locator(ring)).toHaveCount(0);
  await expect.poll(() => phone.asked('device.bright')).toEqual({ on: false });

  await tap('🫥');
  await expect(circles(page)).toHaveCount(0);
  await tap('🫥');
  await expect(circles(page)).toHaveCount(2);
  await expect(circles(ravi.page)).toHaveCount(2);

  const loud = () =>
    page
      .locator('video[data-film], [data-film] video')
      .evaluateAll((all) => Math.max(...all.map((one) => (one as HTMLVideoElement).volume)));
  const was = await loud();
  await tap('🗣️');
  await expect.poll(loud).toBeLessThan(was / 2);
  await tap('🗣️');
  await expect.poll(loud).toBe(was);

  // How much of the film each has, with their names, here only.
  await tap('⏳');
  const notes = floats(page).filter({ hasText: '%' });
  await expect(notes).toHaveCount(2);
  expect((await notes.allTextContents()).map((text) => text.replace(/^\d+%/, '')).toSorted()).toEqual(
    [asha.name, ravi.name].toSorted(),
  );
  await expect(floats(ravi.page)).toHaveCount(0);

  await tap('📍');
  await expect(
    ravi.page
      .getByRole('log')
      .getByRole('listitem')
      .filter({ hasText: /0:\d\d/ }),
  ).toHaveCount(1);

  await runsPast(11, page, ravi.page);
  await tap('⏪');
  await expect.poll(() => second(ravi.page), { timeout: 3_000 }).toBeLessThan(8);
  expect(await second(page)).toBeLessThan(8);

  // Held, they all see it fly.
  const seen = floats(ravi.page).filter({ hasText: '🔦' });
  await bar.getByRole('button', { name: '🔦', exact: true }).hover();
  await page.mouse.down();
  await expect(page.locator('.sang-held-emoji')).toBeVisible();
  await page.mouse.up();
  await expect(seen).toHaveCount(1);

  // Out of the film the phone is as bright as it was.
  await wake(page);
  await page.getByRole('button', { name: 'Keep watching in a corner' }).first().click();
  await expect.poll(() => phone.asked('device.brightness')).toEqual({ by: 0 });
});

test('a mark stands on the film’s line for its owner, on each of their devices', async ({
  world,
  person,
  isMobile,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  await asha.call(routes.auth.keepEmojis, mine);
  const { id } = await asha.makeRoom();
  await comeIn(id, asha, ravi);
  if (isMobile) await Promise.all([asha, ravi].map((who) => who.page.setViewportSize(SIDE)));
  await putOn(asha, world.films.add('Lighthouse.mp4', makeFilm('two minutes').file));
  await runsPast(3, page, ravi.page);
  await page.getByRole('region', { name: 'Reactions' }).getByRole('button', { name: '🔖', exact: true }).click();
  const mark = (on = page) => film(on).getByRole('button', { name: /^Go to your mark at 0:0/ });
  await expect(mark()).toBeVisible();
  await settled(page);
  // On the line where the film was.
  const [there, all] = [await box(mark()), await box(line(page))];
  const secs = ((there.cx - all.x) / all.width) * 120;
  expect(secs).toBeGreaterThan(2);
  expect(secs).toBeLessThan(10);
  await wake(ravi.page);
  await expect(line(ravi.page)).toBeVisible();
  await expect(mark(ravi.page)).toHaveCount(0);

  // Kept with the film in the account; a tap goes there, for everyone.
  await page.reload();
  await runsPast(12, page, ravi.page);
  await wake(page);
  await mark().click();
  await expect.poll(() => second(ravi.page), { timeout: 3_000 }).toBeLessThan(11);

  await wake(page);
  const held = await box(mark());
  await page.mouse.move(held.cx, held.cy);
  await page.mouse.down();
  await expect(mark()).toHaveCount(0);
  await page.mouse.up();
  await page.reload();
  await runsPast(3, page);
  await wake(page);
  await expect(line(page)).toBeVisible();
  await expect(mark()).toHaveCount(0);
});
