// Coming into a room, and staying the same person in it through everything a connection can do.
import type { Page } from '@playwright/test';
import type { Person } from '../kit/person.ts';
import { expect, test } from '../kit/test.ts';

/** Goes into a room and has the list of people beside the film. */
async function enter(who: Person, id: string, name = 'Film night') {
  await who.open(`/r/${id}`);
  await showPeople(who.page, name);
}
/** The room's name, with who is here under it, opens the list. */
const showPeople = (page: Page, name = 'Film night') =>
  page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
const people = (page: Page) => page.getByRole('list', { name: 'People here' }).getByRole('listitem');
const row = (page: Page, who: Person) => people(page).filter({ hasText: who.name });

/** Everything the page is told about the people from now on, so that a blink is seen as well. */
async function writeDownPeople(page: Page): Promise<() => Promise<string[]>> {
  await page.getByRole('list', { name: 'People here' }).evaluate((list) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => seen.push(list.textContent ?? '')).observe(list, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  return () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
}

test('makes a room, sends its link, and a friend signs in and lands in it', async ({ person }) => {
  const asha = await person('asha');
  const ravi = await person('ravi', { signedOut: true });
  await asha.open('/');
  await asha.page.getByRole('button', { name: 'New room' }).first().click();
  await asha.page.getByRole('textbox', { name: 'Name' }).fill('Monsoon night');
  await asha.page.getByRole('button', { name: 'Make the room' }).click();
  await expect(asha.page.getByRole('heading', { name: 'Monsoon night' })).toBeVisible();

  await ravi.page.goto(asha.page.url());
  await ravi.page.getByRole('textbox', { name: 'Username' }).fill(ravi.name);
  await ravi.page.getByRole('textbox', { name: 'Password' }).fill(ravi.password);
  await ravi.page.getByRole('button', { name: 'Sign in' }).click();
  await expect(ravi.page.getByRole('heading', { name: 'Monsoon night' })).toBeVisible();
  for (const { page } of [asha, ravi]) {
    await showPeople(page, 'Monsoon night');
    await expect(people(page)).toHaveCount(2);
  }
});

test('a connection that breaks comes back as the same person [Q-144]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  const seen = await writeDownPeople(asha.page);

  ravi.line.set('cut');
  await expect(row(asha.page, ravi)).toContainText('Lost the connection');
  await expect(ravi.page.getByText('Connection lost')).toBeVisible();
  ravi.line.set('open');
  await expect(ravi.page.getByText('Connection lost')).toBeHidden({ timeout: 12_000 });
  await expect(row(asha.page, ravi)).not.toContainText('Lost the connection');
  // In between nobody saw Ravi leave.
  for (const list of await seen()) expect(list).toContain(ravi.name);
});

test('loading the page again keeps the place', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  const seen = await writeDownPeople(asha.page);
  await ravi.page.reload();
  await showPeople(ravi.page);
  await expect(people(ravi.page)).toHaveCount(2);
  await expect(row(asha.page, ravi)).not.toContainText('Lost the connection');
  for (const list of await seen()) expect(list).toContain(ravi.name);
});

test('leaving is seen at once [Q-144]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  await ravi.page.getByRole('main').getByRole('button', { name: /^More/ }).first().click();
  // A menu beside the button on a laptop, a sheet with buttons on a phone.
  const leave = { name: 'Leave the room' };
  await ravi.page.getByRole('menuitem', leave).or(ravi.page.getByRole('button', leave)).click();
  await expect(people(asha.page)).toHaveCount(1, { timeout: 2_000 });
});

test('a room that slept knows everybody when they speak again', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((one) => enter(one, id)));
  await expect(people(asha.page)).toHaveCount(2);
  await world.beta.sleep(id);
  const mina = await person('mina');
  await enter(mina, id);
  for (const { page } of [asha, ravi, mina]) await expect(people(page)).toHaveCount(3);
});
