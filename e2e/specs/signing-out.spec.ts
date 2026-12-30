// What a page and a device still know of someone once they signed out: here, in another tab, or by somebody else.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { hasFilm, saved } from '../kit/device.ts';
import type { Person } from '../kit/person.ts';
import { expect, test } from '../kit/test.ts';
import { plays, wake } from '../kit/watching.ts';

const signInButton = (page: Page) => page.getByRole('button', { name: 'Sign in' });
const film = (page: Page) => page.locator('[data-film]');

async function signIn(page: Page, { name, password }: Person) {
  await page.getByRole('textbox', { name: 'Username' }).fill(name);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await signInButton(page).click();
}

test('a film they watched alone ends with their sign-in, and the next person doesn’t get it', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha', { signedOut: true }), await person('ravi', { signedOut: true })];
  const { page } = asha;
  await asha.call(routes.auth.signIn, { username: asha.name, password: asha.password });
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  // Loaded again, so that it's also written down where it was.
  await page.reload();
  await expect(film(page)).toBeAttached();
  await wake(page);
  await page.getByRole('button', { name: 'Keep watching in a corner' }).click();
  // A phone's tab, or the foot of a laptop's sidebar.
  const you = page.getByRole('link', { name: 'You', exact: true });
  await you.or(page.getByRole('link', { name: /Settings and account/ })).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(signInButton(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
  await signIn(page, ravi);
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeAttached();
  await expect(film(page)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Harbour');
});

test('their other tab goes with them', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await hasFilm(asha, world, 'Harbour');
  await asha.open('/you');
  const other = await asha.context.newPage();
  await other.goto(new URL('/library?tab=videos', page.url()).href);
  await expect(other.getByRole('link', { name: 'Harbour' }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(signInButton(page)).toBeVisible();
  await expect(signInButton(other)).toBeVisible();
  await expect(other.getByText('Harbour')).toHaveCount(0);
});

test('a page whose person is signed out by the admin shows nothing of theirs any more', async ({ world, person }) => {
  const asha = await person('asha', { role: 'admin' });
  const ravi = await person('ravi');
  await hasFilm(ravi, world, 'Harbour');
  await ravi.open('/library?tab=videos');
  await expect(ravi.page.getByRole('link', { name: 'Harbour' }).first()).toBeVisible();
  // By name: the list comes in pages, and other tests' people are in it.
  const { people } = await asha.call(routes.admin.people, { q: ravi.name });
  const id = people.find(({ username }) => username === ravi.name)?.id ?? 0;
  await asha.call(routes.admin.signOutPerson, { id: String(id) });
  await expect(signInButton(ravi.page)).toBeVisible();
  await expect(ravi.page.getByText('Harbour')).toHaveCount(0);
});

test('an account that’s deleted takes its films off this device', async ({ world, person }) => {
  await person('noor', { role: 'admin' }); // without anyone, Sang would ask to be set up
  const asha = await person('asha', { signedOut: true });
  const { page } = asha;
  await asha.call(routes.auth.signIn, { username: asha.name, password: asha.password });
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('Plays without internet', { exact: true })).toBeVisible({ timeout: 15_000 });
  await asha.open('/you/account');
  await page.getByRole('button', { name: 'Delete your account' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: 'Your password' }).fill(asha.password);
  await sheet.getByRole('button', { name: 'Delete account' }).click();
  await expect(signInButton(page)).toBeVisible();
  await expect.poll(() => saved(page)).toEqual([]);
});
