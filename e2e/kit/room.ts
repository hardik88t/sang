// A room as the people in it see it.
import type { Page } from '@playwright/test';
import type { Person } from './person.ts';

/** Goes into a room and has the list of people beside the film. */
export async function enter(who: Person, id: string, name = 'Film night') {
  await who.open(`/r/${id}`);
  await showPeople(who.page, name);
}
/** The room's name, with who is here under it, opens the list. */
export const showPeople = (page: Page, name = 'Film night') =>
  page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
export const people = (page: Page) => page.getByRole('list', { name: 'People here' }).getByRole('listitem');
export const row = (page: Page, who: Person) => people(page).filter({ hasText: who.name });
