// The buttons of a call circle: how long they stay after a tap.
import { box, comeIn } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

test('a circle’s buttons go by themselves, but not while they are used or reached by keys', async ({
  person,
  isMobile,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await comeIn((await asha.makeRoom()).id, asha);
  await page.getByRole('button', { name: 'Start a call' }).click();
  const mine = page.locator('[data-call-circle]');
  const face = mine.getByRole('button', { name: /^You:/ });
  const buttons = mine.getByRole('button');
  const press = () =>
    isMobile ? face.tap({ position: { x: 20, y: 30 } }) : face.click({ position: { x: 20, y: 30 } });
  await press();
  await expect(buttons).toHaveCount(4);
  const from = Date.now();
  if (!isMobile) await page.mouse.move(5, 5);
  await expect(buttons).toHaveCount(1);
  expect(Date.now() - from).toBeGreaterThan(2000);

  // A second tap still takes them away at once.
  await press();
  await expect(buttons).toHaveCount(4);
  await press();
  await expect(buttons).toHaveCount(1, { timeout: 1000 });

  if (isMobile) return;
  // Held while it's made larger, for longer than they would stay.
  await press();
  const size = await box(mine.getByRole('button', { name: 'Resize your circle' }));
  await page.mouse.move(size.cx, size.cy);
  await page.mouse.down();
  await page.waitForTimeout(3600);
  await expect(buttons).toHaveCount(4);
  await page.mouse.up();
  await page.mouse.move(5, 5);
  await expect(buttons).toHaveCount(1);

  // By keys they wait.
  await face.press('Enter');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(3600);
  await expect(buttons).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(buttons).toHaveCount(1);
});
