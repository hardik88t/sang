import { settles } from '../kit/device.ts';
import { makeFilm } from '../kit/film.ts';
import { test } from '../kit/test.ts';
import { putOn, wake } from '../kit/watching.ts';
for (const solo of [false, true])
test(`pictures ${solo}`, async ({ world, person, isMobile }) => {
  test.setTimeout(90_000);
  const dir = `/tmp/pictures/${isMobile ? 'phone' : 'laptop'}-${solo ? 'alone' : 'room'}`;
  const asha = await person('asha');
  const { page } = asha;
  page.setDefaultTimeout(8000);
  const ring = page.getByRole('button', { name: /of the film is on this device/ });
  const shot = async (name: string) => {
    await wake(page);
    await page.waitForTimeout(500);
    const at = await ring.boundingBox();
    console.info(dir, name, JSON.stringify(at), JSON.stringify(page.viewportSize()), await ring.evaluate((el) => { const b = el.getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return top && el.contains(top); }));
    await page.screenshot({ path: `${dir}-${name}.png` });
  };
  await asha.open('/');
  await settles(asha);
  world.films.trouble = () => ({ kind: 'stops', after: 1_500_000 });
  const url = world.films.add('The long way home from the last station on the line.mp4', makeFilm('two minutes').file);
  if (solo) {
    await asha.open('/');
    await page.getByRole('button', { name: /paste|play a link/i }).first().click().catch(() => {});
    await page.screenshot({ path: `${dir}-start.png` });
    return;
  }
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, url);
  await ring.waitFor({ state: 'attached' });
  await shot('first');
  if (isMobile) {
    await page.setViewportSize({ width: 915, height: 412 });
    await page.waitForTimeout(700);
    await shot('side');
    await page.getByRole('main').getByRole('button', { name: 'Chat', exact: true }).tap();
    await page.waitForTimeout(600);
    await shot('side-chat');
    await page.setViewportSize({ width: 412, height: 839 });
    await page.waitForTimeout(600);
    await wake(page);
    await page.getByRole('main').getByRole('button', { name: 'Fullscreen' }).tap();
    await page.waitForTimeout(600);
    await shot('tall');
  } else {
    await page.getByRole('main').getByRole('button', { name: 'Fullscreen' }).click();
    await page.waitForTimeout(600);
    await shot('full');
  }
  await ring.click();
  await page.waitForTimeout(500);
  await shot('paused');
});
