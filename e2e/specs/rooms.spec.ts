// The rooms someone owns: who gets in, and what happens to those inside when that changes.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { problemsOn } from '../kit/access.ts';
import type { Person } from '../kit/person.ts';
import { enter, people } from '../kit/room.ts';
import { expect, test } from '../kit/test.ts';

/** Opens the page of a new room, with a guest inside it when there is one. */
const details = async (owner: Person, name: string, guest?: Person) => {
  const { id } = await owner.makeRoom(name);
  if (guest) {
    await enter(guest, id, name);
    await expect(people(guest.page).filter({ hasText: 'You' })).toBeVisible();
  }
  await owner.open(`/rooms/${id}`);
  await expect(owner.page.getByRole('heading', { name })).toBeVisible();
  return id;
};
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click();
const setLevel = async (page: Page, level: string) => {
  await press(page, /^Who can open it/);
  await page.getByRole('dialog').getByRole('radio', { name: level }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
};
const onHome = async (person: Person, room: string) => {
  await person.open('/');
  await expect(person.page.getByRole('button', { name: 'New room' }).first()).toBeVisible();
  return person.page.getByRole('main').getByRole('link', { name: room });
};

test('a new room is on nobody else’s Home until they came by its link [Q-231]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const name = `Lantern ${asha.name}`;
  const { id } = await asha.makeRoom(name);
  await expect(await onHome(ravi, name)).toHaveCount(0);
  await ravi.open(`/r/${id}`);
  await expect(ravi.page.getByRole('heading', { name })).toBeVisible();
  await expect(await onHome(ravi, name)).toBeVisible();
});

test('a long name makes no page wider than the phone, and the bar stays in sight', async ({ person, isMobile }) => {
  test.skip(!isMobile, 'only phones lay a page out as wide as what is in it');
  const asha = await person('asha');
  const { page } = asha;
  const title = 'The keeper of the lantern at the far end of the bay, and what the fog left there one winter';
  const { videos } = await asha.call(routes.library.add, {
    links: ['https://films.test/long.mp4'],
    title,
    anyway: true,
  });
  const { id } = await asha.makeRoom('Friday night with everybody we ever knew');
  for (const path of ['/rooms', `/rooms/${id}`, '/library?tab=videos', `/video/${videos[0]?.key}`]) {
    await asha.open(path);
    await expect(page.getByText(path.startsWith('/rooms') ? /^Friday night with/ : title).last()).toBeVisible();
    const bar = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
    const seen = await page.evaluate(() => ({ width: visualViewport?.width, height: visualViewport?.height }));
    expect({ path, width: bar?.width, foot: (bar?.y ?? 0) + (bar?.height ?? 0) }).toEqual({
      path,
      width: seen.width,
      foot: seen.height,
    });
  }
});

test('made private, the others are sent out and it is gone for them [Q-234] [Q-235]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const name = `Harbour ${asha.name}`;
  const id = await details(asha, name, ravi);

  await setLevel(asha.page, 'Private');
  await expect(ravi.page.getByRole('heading', { name: 'You were sent out of this room' })).toBeVisible();
  await expect(await onHome(ravi, name)).toHaveCount(0);
  await ravi.open(`/rooms/${id}`);
  await expect(ravi.page.getByRole('heading', { level: 1, name: 'Not here' })).toBeVisible();

  await setLevel(asha.page, 'Unlisted');
  await expect(await onHome(ravi, name)).toBeVisible();
});

test('someone added comes into a private room; nobody has a made-up name [Q-237] [Q-238]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const name = `Orchard ${asha.name}`;
  const id = await details(asha, name);
  await setLevel(asha.page, 'Private');
  await press(asha.page, /^People added/);
  const sheet = asha.page.getByRole('dialog', { name: 'People added' });
  await sheet.getByRole('textbox').fill('nobody-at-all');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet.getByText(/nobody/i).first()).toBeVisible();
  await sheet.getByRole('textbox').fill(ravi.name);
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet.getByRole('button', { name: `Remove ${ravi.name}` })).toBeVisible();
  await expect(sheet.getByRole('textbox')).toHaveValue(''); // ready for the next one

  await ravi.open(`/r/${id}`);
  await expect(ravi.page.getByRole('heading', { name })).toBeVisible();
  await expect(await onHome(ravi, name)).toBeVisible();
});

test('blocked from inside: out at once, and the room is gone for them [Q-240]', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const name = `Meadow ${asha.name}`;
  await details(asha, name, ravi);
  await press(asha.page, `Block ${ravi.name}`);
  await expect(ravi.page.getByRole('heading', { name: 'You were sent out of this room' })).toBeVisible();
  await expect(await onHome(ravi, name)).toHaveCount(0);
});

test('a guest sees a room’s page and changes nothing', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom('Quiet evening');
  await ravi.open(`/rooms/${id}`);
  await expect(ravi.page.getByRole('heading', { name: 'Quiet evening' })).toBeVisible();
  await expect(ravi.page.getByRole('switch')).toHaveCount(0);
  await expect(ravi.page.getByRole('button', { name: /Delete|Rename|Who can open it/ })).toHaveCount(0);
});

test('a room’s new name and rules are there for everyone, and still there later', async ({ person }) => {
  const asha = await person('asha');
  const id = await details(asha, 'Old name');
  await press(asha.page, /^Rename/);
  const sheet = asha.page.getByRole('dialog');
  await sheet.getByRole('textbox').fill('New name');
  await sheet.getByRole('button', { name: /Rename|Save/ }).click();
  await expect(asha.page.getByRole('heading', { name: 'New name' })).toBeVisible();
  await asha.page.getByRole('switch', { name: 'Calls' }).click();
  await expect(asha.page.getByRole('switch', { name: 'Calls' })).not.toBeChecked();
  await expect.poll(async () => (await asha.call(routes.rooms.get, { id })).rules.calls).toBe(false);
  await asha.page.reload();
  await expect(asha.page.getByRole('heading', { name: 'New name' })).toBeVisible();
  await expect(asha.page.getByRole('switch', { name: 'Calls' })).not.toBeChecked();
});

test('deleting asks first, sends everyone out, and the link is dead', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await details(asha, 'Last night', ravi);
  await press(asha.page, 'Delete this room');
  await asha.page
    .getByRole('alertdialog')
    .or(asha.page.getByRole('dialog'))
    .getByRole('button', { name: 'Delete room' })
    .click();
  await expect(asha.page).toHaveURL(/\/rooms$/);
  const gone = ravi.page.getByRole('heading', { name: 'This room is gone' });
  await expect(gone).toBeVisible();
  // Whoever comes by the link later is told as well.
  await ravi.page.reload();
  await expect(gone).toBeVisible();
});

test('search finds a room by a few letters and opens it, by keyboard alone', async ({ person, isMobile }) => {
  const asha = await person('asha');
  await asha.makeRoom('Copper moon club');
  await asha.open('/');
  await asha.page
    .getByRole('button', { name: /Search/ })
    .first()
    .click();
  const sheet = asha.page.getByRole('dialog', { name: 'Search' });
  await expect(sheet.getByRole('textbox').or(sheet.getByRole('searchbox'))).toBeFocused();
  await asha.page.keyboard.type('copp');
  await expect(sheet.getByRole('link', { name: /Copper moon club/ })).toBeVisible();
  expect(await problemsOn(asha.page)).toEqual([]);
  if (isMobile) await sheet.getByRole('link', { name: /Copper moon club/ }).tap();
  else await asha.page.keyboard.press('Enter');
  await expect(asha.page).toHaveURL(/\/r\//);
});
