// biome-ignore-all lint: a throwaway
import { makeFilm } from '../kit/film.ts';
import { Phone } from '../kit/phone.ts';
import { comeIn } from '../kit/room.ts';
import { test } from '../kit/test.ts';
import { plays, wake } from '../kit/watching.ts';
const dir = (m: boolean) => `/tmp/pictures/${m ? 'phone' : 'laptop'}`;
test('queue', async ({ world, person, isMobile }) => {
  const asha = await person('asha');
  const { page } = asha;
  const folder = world.drive.folder(`Films ${asha.name}`);
  for (const n of ['Paper boats', 'Long river', 'Slow tide', 'Night bus', 'Blue kettle']) world.drive.film(`${n}.mp4`, makeFilm('one minute'), folder);
  await comeIn((await asha.makeRoom()).id, asha);
  await page.getByRole('button', { name: 'Paste a link' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await sheet.getByRole('searchbox').fill(world.drive.link(folder));
  await sheet.getByRole('button', { name: 'See what’s in it' }).click();
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  for (let i = 0; i < 50 && !(await plays(page)); i++) await page.waitForTimeout(200);
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: /^Queue, / }).first().click();
  const rows = page.getByRole('list', { name: 'Queue', exact: true }).getByRole('listitem');
  await rows.nth(2).getByRole('button').first().click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${dir(isMobile)}-queue.png` });
  if (isMobile) { await page.setViewportSize({ width: 839, height: 412 }); await page.waitForTimeout(700); await wake(page); await page.screenshot({ path: `${dir(isMobile)}-queue-side.png` }); }
});
test('settings', async ({ person, isMobile }) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  await page.route('**/assets/index-*.js', (r) => r.abort());
  await asha.open('/');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${dir(isMobile)}-logo.png` });
  await page.unroute('**/assets/index-*.js');
  await Phone.around(page);
  await asha.open('/you/settings');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${dir(isMobile)}-settings.png` });
});
