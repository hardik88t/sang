// biome-ignore-all lint: a throwaway
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { comeIn } from '../kit/room.ts';
import { test } from '../kit/test.ts';
import { openAdd, runsPast, wake } from '../kit/watching.ts';
const dir = (m: boolean) => `/tmp/pictures/${m ? 'phone' : 'laptop'}`;
test('queue pictures', async ({ world, person, isMobile }) => {
  test.setTimeout(90_000);
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const list = async (name: string, names: string[]) => {
    const { videos } = await asha.call(routes.library.add, { links: names.map((n) => world.films.add(`${asha.name}/${n}.mp4`, makeFilm('one minute').file)) });
    const { id } = await asha.call(routes.playlists.create, { name, keys: videos.map((v) => v.key) });
    return { id, videos };
  };
  const sea = await list('Sea stories', ['Paper boats', 'Long river', 'Slow tide', 'Night bus', 'Blue kettle', 'Salt wind', 'Harbour lights']);
  const hills = await list('In the hills', ['Glen', 'Heath', 'Ridge']);
  await comeIn((await asha.makeRoom()).id, asha, ravi);
  const shot = async (name: string) => { await page.waitForTimeout(700); await page.screenshot({ path: `${dir(isMobile)}-${name}.png` }); };
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await openAdd(page);
  await sheet.getByRole('combobox', { name: 'From' }).selectOption(sea.id);
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await runsPast(0, page);
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: /^Queue/ }).first().click();
  const rows = page.getByRole('list', { name: 'Queue', exact: true }).getByRole('listitem');
  await rows.nth(3).getByRole('button').first().click();
  await rows.nth(3).getByText('Playing now').waitFor();
  await page.waitForTimeout(4500);
  await shot('queue');
  if (isMobile) { const was = page.viewportSize()!; await page.setViewportSize({ width: 839, height: 412 }); await page.waitForTimeout(700); await wake(page); await shot('queue-side'); await page.setViewportSize(was); await page.waitForTimeout(500); }
  await openAdd(page);
  await sheet.getByRole('combobox', { name: 'From' }).selectOption(hills.id);
  await shot('add');
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await shot('ask');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await wake(page);
  await page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); }, `/watch/${hills.videos[1]?.key}?list=${hills.id}`);
  await page.getByRole('heading', { level: 1, name: /^You are in/ }).waitFor();
  await shot('library');
});
