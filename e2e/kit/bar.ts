// The film in a room, with the emoji bar, what flies over it and the call's circles.
import type { Page } from '@playwright/test';
import type { Person } from './person.ts';
import { comeIn } from './room.ts';
import { expect } from './test.ts';

export const film = (page: Page) => page.locator('[data-stage]');
export const floats = (page: Page) => film(page).locator('.sang-float');
/** The circles as they stand, from left to right. */
export const circles = (page: Page) => page.locator('[data-call-circle]');

/** With the whole film for the bar: the chat is closed. */
export async function withBar(who: Person, ...others: Person[]) {
  const { id } = await who.makeRoom();
  await comeIn(id, who, ...others);
  return closeChat(who);
}
export async function closeChat({ page }: Person) {
  await page.getByRole('button', { name: 'Close, and make the film bigger' }).click();
  const bar = page.getByRole('region', { name: 'Reactions' });
  await expect(bar).toBeVisible();
  return bar;
}
