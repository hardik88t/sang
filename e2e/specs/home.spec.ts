// What Home says about the rooms.
import { expect, test } from '../kit/test.ts';

test('a room made small is live on Home at once, with who is in it now', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await asha.open('/');
  const { id } = await asha.makeRoom('Monsoon night');
  await asha.open(`/r/${id}`);
  // The list is asked for again only every 15 seconds. What the room says can't wait for that.
  await asha.page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  const pages = asha.page.getByRole('main');
  await expect(pages.getByText('Only you here')).toBeVisible({ timeout: 3_000 });
  await ravi.open(`/r/${id}`);
  await expect(pages.getByRole('link', { name: 'Join Monsoon night' })).toBeVisible({ timeout: 3_000 });
  await expect(pages.getByText(ravi.name).first()).toBeVisible();
});
