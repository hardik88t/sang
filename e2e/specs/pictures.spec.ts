// biome-ignore-all lint: a throwaway
import { makeFilm } from '../kit/film.ts';
import { comeIn } from '../kit/room.ts';
import { test } from '../kit/test.ts';
import { putOn, runsPast, wake } from '../kit/watching.ts';
test('circles', async ({ world, person, isMobile }) => {
  test.skip(!isMobile);
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await putOn(asha, world.films.add('Lantern.mp4', makeFilm('two minutes').file));
  await runsPast(1, page);
  await page.getByRole('main').getByRole('button', { name: 'Reactions', exact: true }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/tmp/pictures/upright.png' });
  await page.setViewportSize({ width: 839, height: 412 });
  await page.waitForTimeout(500);
  await wake(page); await page.waitForTimeout(400);
  await page.screenshot({ path: '/tmp/pictures/side.png' });
});
