// A button whose thing is on, or open, has a faint circle behind it, and its icon stays as it is.
import type { Locator } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';
import { putOn, wake } from '../kit/watching.ts';

const SIDE = { width: 839, height: 412 };

/** What tells on from off: pressed, the circle, and nothing about the icon. */
const looks = (button: Locator) =>
  button.evaluate((el) => {
    const { backgroundColor, backgroundImage, color } = getComputedStyle(el);
    return {
      on: el.ariaPressed === 'true',
      circle: `${backgroundImage} ${backgroundColor}`,
      icon: color + el.querySelector('svg')?.innerHTML,
    };
  });

test('the call, the reactions and the film’s settings show that they are on by a faint circle', async ({
  world,
  person,
  isMobile,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  const main = page.getByRole('main');
  if (isMobile) {
    const smiley = main.getByRole('button', { name: 'Reactions', exact: true });
    const off = await looks(smiley);
    await smiley.click();
    await expect(smiley).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await looks(smiley)).circle).not.toBe(off.circle);
    expect((await looks(smiley)).icon).toBe(off.icon);
    await page.setViewportSize(SIDE);
  }
  await putOn(asha, world.films.add('Tightrope.mp4', makeFilm('two minutes').file));
  await wake(page);
  const bar = main.getByRole('button', { name: /^(Hide|Show) the reactions bar/ });
  const on = await looks(bar);
  expect(on.on).toBe(true);
  await bar.click();
  await expect.poll(async () => (await looks(bar)).on).toBe(false);
  expect((await looks(bar)).icon).toBe(on.icon);

  await wake(page);
  await main.getByRole('button', { name: 'Start a call' }).click();
  await wake(page);
  const call = main.getByRole('button', { name: 'Leave the call' });
  await expect(call).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await looks(call)).circle).toBe(on.circle);

  const settings = page.locator('button[title="Film settings"]');
  await expect(settings).toHaveAttribute('aria-pressed', 'false');
  await settings.click();
  await expect(settings).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await looks(settings)).circle).toBe(on.circle);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveAttribute('aria-pressed', 'false');
});
