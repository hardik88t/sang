// Someone's emojis are in their account, so they're the same on all their devices.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { expect, test } from '../kit/test.ts';

const tile = (page: Page, emoji: string) =>
  page.getByRole('region', { name: 'Your emojis' }).getByRole('button', { name: emoji, exact: true });

test('a change shows on the other device, and one that had its own can have those back', async ({ person }) => {
  const [asha, tablet] = await Promise.all([person('asha'), person('ravi')]);
  // The same person on a second device, which had been set up by itself.
  await tablet.context.clearCookies();
  await tablet.context.addCookies(await asha.context.cookies());
  await tablet.page.addInitScript(() => {
    if (!localStorage.getItem('sang-reactions'))
      localStorage.setItem(
        'sang-reactions',
        JSON.stringify({ emojis: ['🔥'], list: ['👏', '🔥'], had: 3, size: 'lg' }),
      );
  });

  // The first that has its own gives them to the account.
  await asha.open('/you/settings');
  const was = await tile(asha.page, '🤓').getAttribute('aria-pressed');
  await tile(asha.page, '🤓').click();
  const now = was === 'true' ? 'false' : 'true';
  await expect(tile(asha.page, '🤓')).toHaveAttribute('aria-pressed', now);
  await expect.poll(async () => (await asha.call(routes.auth.me, {})).account?.emojis).toBeTruthy();

  await tablet.open('/you/settings');
  await expect(tile(tablet.page, '🤓')).toHaveAttribute('aria-pressed', now);
  await expect(tile(tablet.page, '🎉')).toBeVisible();
  // The size stays its own.
  await expect(tablet.page.getByRole('radio', { name: 'Large' })).toBeChecked();
  await tablet.page.getByRole('button', { name: 'Use those' }).click();
  await expect(tile(tablet.page, '🎉')).toHaveCount(0);
  await expect(tablet.page.getByRole('button', { name: 'Use those' })).toHaveCount(0);

  // And without opening anything again, the first has those too.
  await expect(tile(asha.page, '🎉')).toHaveCount(0);
  await expect(tile(asha.page, '👏')).toHaveAttribute('aria-pressed', 'false');
  await expect(tile(asha.page, '🔥')).toHaveAttribute('aria-pressed', 'true');
});
