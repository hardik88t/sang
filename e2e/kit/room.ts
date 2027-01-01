// A room as the people in it see it.
import type { Locator, Page } from '@playwright/test';
import type { Person } from './person.ts';

/** Goes into a room and has the list of people beside the film. */
export async function enter(who: Person, id: string, name = 'Film night') {
  await who.open(`/r/${id}`);
  await showPeople(who.page, name);
}
/** Everybody is in, and sees that the others are: before that a reaction would reach nobody. */
export const comeIn = (id: string, ...people: Person[]) =>
  Promise.all(
    people.map(async (one) => {
      await one.open(`/r/${id}`);
      await one.page
        .getByRole('main')
        .getByText(people.length > 1 ? new RegExp(`^${people.length} here`) : 'Only you here')
        .waitFor();
    }),
  );
/** The room's name, with who is here under it, opens the list. */
export const showPeople = (page: Page, name = 'Film night') =>
  page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
export const people = (page: Page) => page.getByRole('list', { name: 'People here' }).getByRole('listitem');
export const row = (page: Page, who: Person) => people(page).filter({ hasText: who.name });

/** Where something is on the page, with its middle. */
export const box = async (what: Locator) => {
  const at = await what.boundingBox();
  if (!at) throw new Error('It has no place on the page');
  return { ...at, right: at.x + at.width, bottom: at.y + at.height, cx: at.x + at.width / 2, cy: at.y + at.height / 2 };
};

/** Where one reacts: a phone held upright has a row over the chat's box, once it's asked for, anything wider the bar over the film. */
export async function reactions(page: Page, upright: boolean): Promise<Locator> {
  if (!upright) return page.getByRole('region', { name: 'Reactions' });
  await page.getByRole('button', { name: 'Reactions', exact: true }).click();
  return page.locator('[data-emoji-row]');
}
