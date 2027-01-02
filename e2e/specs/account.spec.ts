// Letting people in, and what they and the admin do about accounts.
import { routes } from '@sang/protocol';
import type { Person } from '../kit/person.ts';
import { expect, test } from '../kit/test.ts';

/** The admin's page, with only this person in its list: other tests' people share the server. */
async function find(admin: Person, whom: Person): Promise<void> {
  await admin.open('/admin');
  const search = admin.page.getByRole('searchbox', { name: 'Find someone' });
  const menu = admin.page.getByRole('button', { name: `More for ${whom.name}` });
  await expect(search.or(menu).first()).toBeVisible();
  if (await search.isVisible()) await search.fill(whom.name);
  await expect(menu).toBeVisible();
}
async function choose({ page }: Person, whom: Person, what: string): Promise<void> {
  await page.getByRole('button', { name: `More for ${whom.name}` }).click();
  // A menu beside the button on a laptop, a sheet of buttons on a phone.
  const action = { name: new RegExp(`^${what}`) };
  await page.getByRole('menuitem', action).or(page.getByRole('dialog').getByRole('button', action)).click();
}
/** The link in the sheet that just opened. It is shown this once. */
async function shownLink({ page }: Person): Promise<string> {
  const link = page.getByRole('dialog').getByText(/^https:\/\//);
  await expect(link).toBeVisible();
  return (await link.textContent()) ?? '';
}
const home = ({ page }: Person) => page.getByRole('button', { name: 'New room' }).first();

test('an invite makes one account, and then it is used up [Q-156] [Q-440]', async ({ person }) => {
  const asha = await person('asha', { role: 'admin' });
  const [ravi, noor] = await Promise.all([person('ravi', { signedOut: true }), person('noor', { signedOut: true })]);
  await asha.open('/admin');
  await asha.page.getByRole('button', { name: 'Invite', exact: true }).click();
  const link = await shownLink(asha);

  await ravi.page.goto(link);
  await expect(ravi.page.getByRole('heading', { name: `${asha.name} invites you to Sang` })).toBeVisible();
  // A name somebody has is said beside the name, and the invite is still good.
  await ravi.page.getByRole('textbox', { name: 'Pick a username' }).fill(ravi.name);
  await ravi.page.getByRole('textbox', { name: 'Pick a password' }).fill('a long enough one');
  await ravi.page.getByRole('button', { name: 'Join' }).click();
  await expect(ravi.page.getByText('Someone already has that name')).toBeVisible();
  await ravi.page.getByRole('textbox', { name: 'Pick a username' }).fill(`${ravi.name}-new`);
  await ravi.page.getByRole('button', { name: 'Join' }).click();
  await expect(home(ravi)).toBeVisible();
  // The word in the link isn't left behind for whoever uses this browser next.
  expect(ravi.page.url()).not.toContain('#');

  await noor.page.goto(link);
  await expect(noor.page.getByText('This link was already used')).toBeVisible();
});

test('a sign-in link lets someone back in, once, to choose a new password [Q-161]', async ({ person }) => {
  const asha = await person('asha', { role: 'admin' });
  const ravi = await person('ravi', { signedOut: true });
  await find(asha, ravi);
  await choose(asha, ravi, 'Make a sign-in link');
  const link = await shownLink(asha);

  const { page } = ravi;
  await page.goto(link);
  await page.getByRole('button', { name: `Sign in as ${ravi.name}` }).click();
  await expect(home(ravi)).toBeVisible();
  const again = await ravi.context.newPage();
  await again.goto(link);
  await expect(again.getByText('This link was already used')).toBeVisible();

  await ravi.open('/you/account');
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'New password' }).fill('remembered this time');
  await page.getByRole('dialog').getByRole('button', { name: 'Change it' }).click();
  await expect(page.getByText('Password changed')).toBeVisible();
  await ravi.context.clearCookies();
  await ravi.call(routes.auth.signIn, { username: ravi.name, password: 'remembered this time' });
});

test('the admin pages aren’t there for anyone else [Q-157]', async ({ person }) => {
  const ravi = await person('ravi');
  for (const path of ['/admin', '/admin/log']) {
    await ravi.open(path);
    await expect(ravi.page.getByRole('heading', { name: 'Not here' })).toBeVisible();
  }
  await ravi.open('/you');
  await expect(ravi.page.getByRole('link', { name: /^Account/ })).toBeVisible();
  await expect(ravi.page.getByRole('link', { name: /^Admin/ })).toHaveCount(0);
});

test('the admin trusts someone, signs them out, and it is written down [Q-157]', async ({ person }) => {
  const asha = await person('asha', { role: 'admin' });
  const ravi = await person('ravi');
  await ravi.open('/');
  await expect(home(ravi)).toBeVisible();
  await find(asha, ravi);
  await choose(asha, ravi, 'Trust');
  await expect(asha.page.getByText('Trusted', { exact: true })).toBeVisible();
  await choose(asha, ravi, 'Sign out everywhere');
  await expect(asha.page.getByText('signed out', { exact: false }).first()).toBeVisible();
  await expect(ravi.page.getByRole('button', { name: 'Sign in' })).toBeVisible();

  await asha.open('/admin/log');
  for (const did of [`trusted ${ravi.name}`, `signed ${ravi.name} out everywhere`])
    await expect(asha.page.getByText(did)).toBeVisible();
});

test('the admin sees where videos may come from, and that Google takes the key', async ({ person, world }) => {
  const asha = await person('asha', { role: 'admin' });
  await asha.open('/admin');
  const part = asha.page.getByRole('region', { name: 'Where videos come from' });
  await expect(part).toContainText(/Films and folders shared by link. Tried /);
  await expect(part.getByRole('link', { name: /^Storage/ })).toBeVisible();
  expect(await asha.page.content()).not.toContain(world.drive.key);
});

test('the admin closes a private room without being told whose evening it was [Q-253]', async ({ person }) => {
  const asha = await person('asha', { role: 'admin' });
  const ravi = await person('ravi');
  const { id } = await ravi.call(routes.rooms.create, { name: 'Just the two of us', visibility: 'private' });
  await ravi.open(`/r/${id}`);
  await expect(ravi.page.getByRole('heading', { name: 'Just the two of us' })).toBeVisible();
  await asha.open('/admin');
  const close = asha.page.getByRole('button', { name: `Close the private room of ${ravi.name}` });
  const all = asha.page.getByRole('button', { name: /^Show all/ });
  await expect(close.or(all).first()).toBeVisible();
  if (await all.isVisible()) await all.click();
  await expect(asha.page.getByText('Just the two of us')).toHaveCount(0);
  await close.click();
  await asha.page.getByRole('dialog').getByRole('button', { name: 'Close the room' }).click();
  await expect(close).toHaveCount(0);
  await expect(ravi.page.getByRole('heading', { name: 'This room is gone' })).toBeVisible();
});

test('a public room opens its page from Admin, with who is in it and its link', async ({ person }) => {
  const [asha, ravi] = [await person('asha', { role: 'admin' }), await person('ravi')];
  const { page } = asha;
  const name = `Open house of ${ravi.name}`;
  const { id } = await ravi.call(routes.rooms.create, { name, visibility: 'public' });
  await ravi.open(`/r/${id}`);
  await expect(ravi.page.getByRole('heading', { name })).toBeVisible();
  await asha.open('/admin');
  const room = page.getByRole('main').getByRole('link', { name });
  const all = page.getByRole('button', { name: /^Show all/ });
  await expect(room.or(all).first()).toBeVisible();
  if (await all.isVisible()) await all.click();
  await room.click();
  await expect(page).toHaveURL(new RegExp(`/rooms/${id}$`));
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByRole('main').getByText(ravi.name).first()).toBeVisible();
});

test('someone who has to sign in first gets the page they asked for, not the “no” from before [Q-155]', async ({
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha', { role: 'admin' }), person('ravi', { signedOut: true })]);
  const { page } = ravi;
  const { id } = await asha.makeRoom('Rainy Sunday');
  await ravi.signUp();
  for (const [path, there] of [
    ['/', home(ravi)],
    [`/r/${id}`, page.getByRole('main', { name: 'Rainy Sunday' })],
  ] as const) {
    await ravi.context.clearCookies();
    await ravi.open(path);
    await page.getByRole('textbox', { name: 'Username' }).fill(ravi.name);
    await page.getByRole('textbox', { name: 'Password' }).fill(ravi.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(there).toBeVisible();
  }
});

test('someone signs out their other devices, and deletes their account', async ({ person }) => {
  await person('asha', { role: 'admin' }); // without anyone, Sang would ask to be set up
  const ravi = await person('ravi', { signedOut: true });
  const { page } = ravi;
  const who = { username: ravi.name, password: ravi.password };
  await ravi.call(routes.auth.signIn, who); // somewhere else
  await ravi.context.clearCookies();
  await ravi.call(routes.auth.signIn, who);
  await ravi.open('/you/account');
  await page.getByRole('button', { name: 'Sign out the others' }).click();
  await expect(page.getByRole('button', { name: 'Sign out the others' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete your account' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: 'Your password' }).fill('not this one');
  await sheet.getByRole('button', { name: 'Delete account' }).click();
  await expect(sheet.getByText(/wrong|isn’t/i)).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Your password' }).fill(ravi.password);
  await sheet.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(ravi.call(routes.auth.signIn, who)).rejects.toThrow('don’t go together');
});

test('while the admin lets anyone in, a stranger makes an account and lands where they were going', async ({
  person,
}) => {
  const asha = await person('asha', { role: 'admin' });
  const noor = await person('noor', { signedOut: true });
  const { id } = await asha.makeRoom();
  await asha.open('/admin');
  const open = asha.page.getByRole('switch', { name: /Anyone can make an account/ });
  // The switch moves at once, and the server hears of it a moment later.
  const saved = asha.page.waitForResponse((r) => r.request().method() !== 'GET' && r.url().includes('/api/admin/'));
  await open.click();
  await expect(open).toBeChecked();
  expect((await saved).ok()).toBe(true);
  try {
    await noor.open(`/r/${id}`);
    await noor.page.getByRole('button', { name: 'Make an account' }).click();
    await noor.page.getByRole('textbox', { name: 'Pick a username' }).fill(`${noor.name}-new`);
    await noor.page.getByRole('textbox', { name: 'Pick a password' }).fill('a long enough one');
    await noor.page.getByRole('button', { name: 'Join' }).click();
    await expect(noor.page.getByRole('heading', { name: 'Film night' }).first()).toBeVisible();
  } finally {
    // Other tests share this Sang.
    await asha.call(routes.admin.changeSettings, { signUps: false });
  }
});

test('a switch of the site moves at once, ends on the last tap, and goes back when it can’t be saved [Q-395] [Q-396] [Q-397]', async ({
  person,
}) => {
  const asha = await person('asha', { role: 'admin', keeps: false });
  const { page } = asha;
  await asha.open('/admin');
  const chat = page.getByRole('switch', { name: /chat/i });
  await expect(chat).toBeChecked();
  // No answer comes before all three taps are there.
  const tapped = Promise.withResolvers<void>();
  let saving = 0;
  let most = 0;
  let answered = 0;
  let isDown = false;
  await page.route('**/api/admin/settings', async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    if (isDown) return route.abort();
    most = Math.max(most, ++saving);
    await tapped.promise;
    const answer = await route.fetch();
    saving--;
    await route.fulfill({ response: answer });
    answered++;
  });
  try {
    for (const on of [false, true, false]) {
      await chat.click();
      await expect(chat).toBeChecked({ checked: on });
    }
    tapped.resolve();
    await expect.poll(() => answered).toBe(3);
    expect(await asha.call(routes.admin.settings, {})).toMatchObject({ chat: false });
    await expect(chat).not.toBeChecked();
    expect(most).toBe(1);

    isDown = true;
    await chat.click();
    await expect(page.getByText(/can’t be reached/).first()).toBeVisible();
    await expect(chat).not.toBeChecked();
    isDown = false;
    await chat.click();
    await expect.poll(async () => (await asha.call(routes.admin.settings, {})).chat).toBe(true);
  } finally {
    // Other tests share this Sang.
    await asha.call(routes.admin.changeSettings, { chat: true });
  }
});

test('what someone had on the old Sang arrives by itself, and they are told what couldn’t come', async ({ person }) => {
  const ravi = await person('ravi', { keeps: false });
  const { page } = ravi;
  // This Sang has no other one before it, so its answer about that is made here. The server's own tests have the rest.
  let came: 'waiting' | 'failed' | 'done' = 'waiting';
  await page.route('**/api/me', async (route) => {
    const answer = await route.fetch();
    const me = await answer.json();
    const stayed = came === 'done' ? { zips: ['Old cartoons'], films: 2, failed: 0 } : null;
    await route.fulfill({ response: answer, json: { ...me, account: { ...me.account, bringing: came, stayed } } });
  });
  await page.route('**/api/account/bring', async (route) => {
    came = 'done';
    await route.fulfill({ status: 204 });
  });
  await ravi.open('/');
  await expect(page.getByText('is on its way')).toBeVisible();
  came = 'done';
  await expect(page.getByText('Your Library is here')).toBeVisible();
  await expect(page.getByText('is on its way')).toHaveCount(0);

  came = 'failed';
  await ravi.open('/');
  await page.getByRole('button', { name: 'Bring it' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: `Password of ${ravi.name} on the old Sang` }).fill(ravi.password);
  await sheet.getByRole('button', { name: 'Bring it' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('didn’t come over yet')).toHaveCount(0);
  // Nobody is reminded of it where they look after their account.
  await ravi.open('/you/account');
  await expect(page.getByRole('button', { name: /^Change password/ })).toBeVisible();
  await expect(page.getByText(/old Sang|Bring/)).toHaveCount(0);
});
