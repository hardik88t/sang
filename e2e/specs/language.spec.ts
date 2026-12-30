// Sang speaks the device's language when it knows it, and the one picked in Settings before that.
import type { Page } from '@playwright/test';
import { expect, test } from '../kit/test.ts';

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

test('a device in Gujarati has Sang in Gujarati, with what the server says', async ({ person }) => {
  const asha = await person('asha', { language: 'gu-IN', signedOut: true });
  const { page } = asha;
  await asha.open('/you/settings');
  await expect(heading(page, 'Sangમાં સાઇન ઇન કરો')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'gu-IN');
  const password = page.getByRole('textbox', { name: 'પાસવર્ડ' });
  const go = page.getByRole('button', { name: 'સાઇન ઇન કરો' });
  await page.getByRole('textbox', { name: 'યુઝરનેમ' }).fill(asha.name);
  await password.fill('something else');
  await go.click();
  await expect(page.getByText('એ નામ અને પાસવર્ડ મળતાં નથી')).toBeVisible();
  await password.fill(asha.password);
  await go.click();
  await expect(heading(page, 'સેટિંગ')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'ડિવાઇસ પ્રમાણે' }).last()).toBeChecked();
});

test('a language Sang doesn’t speak gets English, and another one can be picked', async ({ person }) => {
  const ravi = await person('ravi', { language: 'hi-IN' });
  const { page } = ravi;
  await ravi.open('/you/settings');
  await expect(heading(page, 'Settings')).toBeVisible();
  await page.getByRole('radio', { name: 'ગુજરાતી' }).click();
  await expect(heading(page, 'સેટિંગ')).toBeVisible();
  // It stays, for every page that comes after.
  await ravi.open('/library');
  await expect(heading(page, 'લાઇબ્રેરી')).toBeVisible();
  await ravi.open('/you/settings');
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(heading(page, 'Settings')).toBeVisible();
});

test('in one room everybody reads their own language, and a new one waits for the film', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha', { language: 'gu-IN', on: 'laptop' }), person('ravi')]);
  const { id } = await asha.makeRoom();
  const { page } = asha;
  await asha.open(`/r/${id}`);
  await page.getByRole('main').getByText('અહીં ફક્ત તમે છો').waitFor();
  await ravi.open(`/r/${id}`);
  await expect(page.getByRole('log').getByText(`${ravi.name} જોડાયા`)).toBeVisible();
  await expect(ravi.page.getByRole('main').getByText(/^2 here/)).toBeVisible();

  await page.getByRole('button', { name: 'Film night માટે વધુ' }).click();
  await page.getByRole('menuitem', { name: 'સેટિંગ' }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await page.keyboard.press('Escape');
  // A fresh page would cut the film and the call, so that is for them to say.
  await expect(page.getByRole('main').getByText(/^અહીં 2/)).toBeVisible();
  await page.getByRole('button', { name: 'હમણાં બદલો' }).click();
  await expect(page.getByRole('main').getByText(/^2 here/)).toBeVisible();
});
