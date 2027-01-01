// Setting up your own reactions: which ones, and in which order.
import { problemsOn } from '../kit/access.ts';
import { box } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

test('a tap puts an emoji on the bar or takes it off, and the order is dragged or moved by the arrows', async ({
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/you/settings');
  const bar = page.getByRole('region', { name: 'Your reactions bar' });
  const order = async () => {
    const all = await bar
      .getByRole('button')
      .evaluateAll((el) => el.map((e) => [Number(e.style.order), e.textContent]));
    return all.sort(([a], [b]) => Number(a) - Number(b)).map(([, emoji]) => emoji);
  };
  const choice = (emoji: string) =>
    page.getByRole('group', { name: 'Which ones are on it' }).getByRole('button', { name: emoji, exact: true });
  await expect(bar).toBeVisible();
  const was = await order();
  expect(was.slice(0, 3)).toEqual(['😂', '😍', '😱']);

  await choice('😍').click();
  await expect(choice('😍')).toHaveAttribute('aria-pressed', 'false');
  await choice('🏆').click();
  await expect(choice('🏆')).toHaveAttribute('aria-pressed', 'true');
  expect(await order()).toEqual([...was.filter((e) => e !== '😍'), '🏆']);

  // One that isn't among them stays to choose from after it's taken off.
  await page.getByLabel('Or type or paste any emoji').fill('🦖');
  await expect(choice('🦖')).toHaveAttribute('aria-pressed', 'true');
  await choice('🦖').click();
  await expect(choice('🦖')).toHaveAttribute('aria-pressed', 'false');

  const tile = (emoji: string) => bar.getByRole('button', { name: new RegExp(`^${emoji}`) });
  await tile('😂').scrollIntoViewIfNeeded();
  const [from, to] = [await box(tile('😂')), await box(tile('😭'))];
  await page.mouse.move(from.cx, from.cy);
  await page.mouse.down();
  await page.mouse.move(to.cx, to.cy, { steps: 5 });
  await page.mouse.up();
  expect((await order()).slice(0, 3)).toEqual(['😱', '😭', '😂']);

  await tile('😂').click();
  await page.getByRole('button', { name: 'Move 😂 forward' }).click();
  expect((await order()).slice(0, 3)).toEqual(['😱', '😂', '😭']);
  expect(await problemsOn(page)).toEqual([]);
  await page.getByRole('button', { name: 'Take 😂 off' }).click();
  await expect(choice('😂')).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(tile('😱')).toBeVisible();
  expect((await order()).slice(0, 2)).toEqual(['😱', '😭']);
});
