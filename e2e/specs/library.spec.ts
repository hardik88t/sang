// The Library: how films get in, what people do with them there, and how they get from there into a room.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { hold } from '../kit/picking.ts';
import { expect, test, type World } from '../kit/test.ts';

const { library, playlists } = routes;
const film = () => makeFilm('one minute');
const videos = (page: Page) => page.getByRole('main').getByRole('listitem');
/** What the page lists, in this order. */
const lists = (page: Page, names: string[]) => expect(videos(page).getByRole('heading')).toHaveText(names);

/** Films on a site, each at an address of its own. */
const links = (world: World, who: Person, names: string[]) =>
  names.map((name) => world.films.add(`${who.name}/${encodeURIComponent(name)}.mp4`, film().file));

/** Their Library with these in it, the first one first. */
const has = async (who: Person, world: World, names: string[]) =>
  (await who.call(library.add, { links: links(world, who, names) })).videos;
async function makePlaylist(who: Person, world: World, name: string, names: string[]) {
  const all = await has(who, world, names);
  return who.call(playlists.create, { name, keys: all.map((video) => video.key) });
}

/** ⋮ of one thing, and what's chosen in it. */
async function choose(page: Page, name: string, what: string | RegExp) {
  await page
    .getByRole('button', { name: `More for ${name}` })
    .first()
    .click();
  await page
    .getByRole('menuitem', { name: what })
    .or(page.getByRole('dialog').getByRole('button', { name: what }))
    .click();
}
test('a pasted Drive folder becomes a playlist that keeps up with it, and opens by its address [Q-109] [Q-199] [Q-200]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const folder = world.drive.folder(`Lantern films ${asha.name}`);
  world.drive.film('Lantern 1.mp4', film(), folder);
  world.drive.film('Lantern 2.mp4', film(), folder);
  const { page } = asha;

  await asha.open('/library?tab=videos');
  await page.getByRole('button', { name: 'Add a link' }).first().click();
  await page.getByRole('textbox', { name: /^A link to a video/ }).fill(world.drive.link(folder));
  await expect(page.getByRole('status').filter({ hasText: 'Google Drive folder' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to Library' }).click();

  await expect(page.getByRole('heading', { name: `Lantern films ${asha.name}` }).first()).toBeAttached();
  await expect(videos(page)).toHaveCount(2);
  await lists(page, ['Lantern 1', 'Lantern 2']);
  // It's changed in the folder, not here.
  await expect(page.getByRole('button', { name: 'Reorder' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add videos' })).toBeHidden();

  world.drive.film('Lantern 3.mp4', film(), folder);
  await page.getByRole('button', { name: 'Look for new ones' }).click();
  await expect(videos(page)).toHaveCount(3);
  await expect(page.getByText('1 new video')).toBeVisible();

  await page.reload();
  await expect(videos(page)).toHaveCount(3);
});

test('hold one, tap the others: watched, a playlist, taken out, removed [Q-444]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await has(asha, world, ['Kite', 'Lamp', 'Moon']);
  await asha.open('/library?tab=videos');
  await expect(videos(page)).toHaveCount(3);
  const pickTwo = async () => {
    await hold(page, videos(page).nth(0));
    await videos(page).nth(1).getByRole('button', { name: 'Lamp' }).click();
  };

  await pickTwo();
  await page.getByRole('button', { name: 'Watched', exact: true }).click();
  await expect(videos(page).getByText('Watched')).toHaveCount(2);

  await pickTwo();
  await page.getByRole('button', { name: 'Playlist', exact: true }).click();
  await page.getByRole('button', { name: 'New playlist' }).last().click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Night films');
  await page.getByRole('button', { name: 'Make playlist' }).click();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(videos(page)).toHaveCount(2);

  await hold(page, videos(page).nth(0));
  await page.getByRole('button', { name: 'Take out', exact: true }).click();
  await expect(videos(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(videos(page)).toHaveCount(2);
  await lists(page, ['Kite', 'Lamp']);

  await asha.open('/library?tab=videos');
  await expect(videos(page).getByText(/In Night films/)).toHaveCount(2);
  await pickTwo();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }).click();
  await expect(videos(page)).toHaveCount(1);
  await lists(page, ['Moon']);
});

test('hold the first and the last, and all between them are picked', async ({ world, person }, { project }) => {
  const asha = await person('asha');
  const { page } = asha;
  await has(asha, world, ['Kite', 'Lamp', 'Moon', 'Nest', 'Oar']);
  await asha.open('/library?tab=videos');
  await expect(videos(page)).toHaveCount(5);
  await hold(page, videos(page).nth(3), 1);
  await hold(page, videos(page).nth(1), 3);
  await expect(videos(page).getByRole('button', { pressed: true })).toHaveText(['Lamp', 'Moon', 'Nest']);
  // One of them can still be taken off, and a laptop has the Shift key for it.
  await videos(page).nth(2).getByRole('button').click();
  await expect(page.getByText('2 picked')).toBeVisible();
  if (project.name === 'phone') return;
  await videos(page)
    .nth(4)
    .getByRole('button')
    .click({ modifiers: ['Shift'] });
  await expect(videos(page).getByRole('button', { pressed: true })).toHaveText(['Lamp', 'Moon', 'Nest', 'Oar']);
});

test('a long list goes on by itself, and Back comes to the same place in it', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const link = (n: number) => world.films.add(`${asha.name}/${n}.mp4`, film().file);
  await world.beta.fill(
    asha.name,
    Array.from({ length: 250 }, (_, n) => ({ kind: 'link', ref: link(n), title: `Film ${n}` })),
  );
  await asha.open('/library?tab=videos');
  for (const n of [100, 200, 250]) {
    await expect(videos(page)).toHaveCount(n);
    await videos(page).last().scrollIntoViewIfNeeded();
  }
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  const far = videos(page).filter({ has: page.getByRole('heading', { name: 'Film 40', exact: true }) });
  await far.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'More for Film 40' }).click();
  const place = () => page.evaluate(() => window.scrollY);
  const left = await place();
  // Not Playwright's own press: to reach a line at the menu's edge it moves the page as well, and nobody's hand does.
  await page
    .getByRole('menuitem', { name: 'Details' })
    .or(page.getByRole('dialog').getByRole('button', { name: 'Details' }))
    .dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Film 40' }).first()).toBeVisible();
  await expect(videos(page)).not.toHaveCount(250);
  await page.goBack();
  await expect(far).toBeInViewport();
  await expect.poll(place).toBe(left);
});

test('a tick far down a long sheet leaves the sheet where it is', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await has(asha, world, ['Kite']);
  await asha.call(playlists.create, { name: 'Oldest' });
  for (let n = 1; n <= 25; n++) await asha.call(playlists.create, { name: `Evening ${n}` });
  await asha.open('/library?tab=videos');
  await choose(page, 'Kite', 'Save to playlist');
  const sheet = page.getByRole('dialog');
  await sheet.getByText('Oldest').click();
  await expect(sheet.getByRole('checkbox', { name: 'Oldest' })).toBeChecked();
  await expect(sheet.getByRole('heading', { name: 'Save to playlist' })).toBeInViewport();
});

test('a video gets a name of its own, and keeps it [Q-212]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await has(asha, world, ['clip-0042']);
  await asha.open('/library?tab=videos');
  await choose(page, 'clip-0042', 'Rename');
  await page.getByRole('textbox', { name: 'Name' }).fill('Birthday');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(videos(page).getByRole('heading', { name: 'Birthday' })).toBeVisible();
  await asha.call(library.add, { links: links(world, asha, ['clip-0042']) });
  await page.reload();
  await lists(page, ['Birthday']);
});

test('a playlist is put in another order with the keyboard, and stays that way', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await makePlaylist(asha, world, 'In order', ['One', 'Two', 'Three']);
  await asha.open(`/playlist/${id}`);
  await page.getByRole('button', { name: 'Reorder' }).click();
  const moved = page.waitForResponse((answer) => answer.url().endsWith('/move'));
  await page.getByRole('button', { name: /^Move Three/ }).press('ArrowUp');
  await lists(page, ['One', 'Three', 'Two']);
  await moved;
  await page.reload();
  await lists(page, ['One', 'Three', 'Two']);
});

test('a private playlist is opened for a friend by its link, and by nothing else [Q-244]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await makePlaylist(asha, world, 'For friends', ['One', 'Two']);
  await ravi.open(`/playlist/${id}`);
  await expect(ravi.page.getByText('There’s no playlist here')).toBeVisible();

  await asha.open(`/playlist/${id}`);
  await asha.page.getByRole('button', { name: 'Private' }).click();
  await asha.page.getByRole('radio', { name: /^Unlisted/ }).click();
  await expect(asha.page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  const { share } = await asha.call(playlists.get, { id });

  await ravi.open(`/l/${share}`);
  await expect(videos(ravi.page)).toHaveCount(2);
  await expect(ravi.page).toHaveURL(new RegExp(`/playlist/${id}$`));
  await expect(ravi.page.getByRole('button', { name: 'Reorder' })).toBeHidden();
  await ravi.open('/library?tab=shared');
  await expect(ravi.page.getByRole('link', { name: 'For friends' })).toBeVisible();
  await expect(ravi.page.getByText(`by ${asha.name}`)).toBeVisible();

  // Off the list, and back on it.
  await ravi.page.getByRole('link', { name: 'For friends' }).click();
  await choose(ravi.page, 'For friends', /^Take off my list/);
  await expect(ravi.page.getByText('For friends is off your list')).toBeVisible();
  await ravi.open('/library?tab=shared');
  // Other tests share the server, and make things public.
  const main = ravi.page.getByRole('main');
  const some = main.getByRole('article').or(videos(ravi.page));
  await expect(main.getByText('Nothing shared with you').or(some).first()).toBeVisible();
  await expect(main.getByRole('link', { name: 'For friends' })).toHaveCount(0);
});

test('the Library says who can see each thing, or whose it is [Q-428] [Q-430]', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const [family, trips] = [
    await makePlaylist(asha, world, 'Family', ['Goa', 'Diu']),
    await makePlaylist(ravi, world, 'Ravi’s trips', ['Trek']),
  ];
  const [loose] = await has(asha, world, ['Kutch']);
  await asha.call(library.change, { key: loose?.key ?? '', visibility: 'unlisted' });
  const { share } = await ravi.call(playlists.change, { id: trips.id, visibility: 'unlisted' });
  await asha.call(library.open, { share: share ?? '' });

  const card = (name: string) => page.getByRole('main').getByRole('article').filter({ hasText: name });
  await asha.open('/library?tab=playlists');
  await expect(card('Family')).toContainText('Private');
  await asha.open('/library?tab=shared');
  await expect(card('Ravi’s trips')).toContainText(`by ${ravi.name}`);
  // A video says it only when others can see it: by itself, or through a playlist it's in.
  const video = (name: string) => videos(page).filter({ hasText: name });
  await asha.open('/library?tab=videos');
  await expect(video('Kutch')).toContainText('Unlisted');
  await expect(video('Goa')).not.toContainText(/Unlisted|Public/);
  await asha.call(playlists.change, { id: family.id, visibility: 'unlisted' });
  await expect(video('Goa')).toContainText('Unlisted');

  // What it says on a playlist of one's own is also how to change it. On a friend's there's nothing to change.
  const level = page.getByRole('main').getByRole('button', { name: /^(Private|Unlisted|Public)$/ });
  const add = page.getByRole('button', { name: 'Add videos' });
  await asha.open(`/playlist/${family.id}`);
  await expect(level).toHaveText('Unlisted');
  await expect(add).toBeVisible();
  await asha.open(`/playlist/${trips.id}`);
  await expect(page.getByText(`by ${ravi.name}`)).toBeVisible();
  await expect(videos(page)).toHaveCount(1);
  for (const change of [level, add, page.getByRole('button', { name: 'Reorder' })]) await expect(change).toHaveCount(0);
});

test('a video a friend shared goes off the list, and Undo brings it back', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const [video] = await has(asha, world, ['For Ravi']);
  const { share } = await asha.call(library.change, { key: video?.key ?? '', visibility: 'unlisted' });
  const { page } = ravi;
  await ravi.open(`/l/${share}`);
  await page.getByRole('button', { name: 'Take off my list' }).click();
  await expect(page).toHaveURL(/tab=shared/);
  await expect(page.getByText('For Ravi is off your list')).toBeVisible();
  await expect(videos(page).filter({ hasText: 'For Ravi' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(videos(page).getByRole('link', { name: 'For Ravi' })).toBeVisible();
});

test('from a video into a room that is made for it, and goes when the evening is over [Q-232]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  const [video] = await has(asha, world, ['Together']);
  await asha.open(`/video/${video?.key}`);
  await page.getByRole('button', { name: 'Watch in a room' }).click();
  await page.getByRole('button', { name: 'New room' }).last().click();
  await expect(page.getByText('It opens with Together.')).toBeVisible();
  await page.getByRole('button', { name: 'Make the room' }).click();
  await expect(page).toHaveURL(/\/r\//);
  const id = new URL(page.url()).pathname.split('/').at(-1) ?? '';
  expect(await asha.call(routes.rooms.get, { id })).toMatchObject({ kept: false, visibility: 'unlisted' });
});

test('search finds what is typed, and plays a link', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  // A word no other test uses: what those make public is found here too.
  await makePlaylist(asha, world, 'Marsh evenings', ['Marsh birds', 'Snow']);
  await asha.open('/');
  await page.getByRole('button', { name: 'Search' }).first().click();
  const box = page
    .getByRole('searchbox')
    .or(page.getByRole('textbox', { name: /paste a link/ }))
    .last();
  await box.fill('marsh');
  const found = page.getByRole('dialog').getByRole('link');
  await expect(found).toHaveCount(2);
  await expect(found.nth(0)).toContainText('Marsh evenings');
  await expect(found.nth(1)).toContainText('Marsh birds');

  const [link] = links(world, asha, ['Pasted']);
  await box.fill(link ?? '');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(/\/watch\//);
  expect((await asha.call(library.videos, { in: 'mine', q: 'pasted' })).videos).toHaveLength(1);
});

test('Home goes on where they left off, and a video can be taken off it [Q-215]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const [video] = await has(asha, world, ['Halfway']);
  await asha.call(routes.films.progress, { key: video?.key ?? '', at: 31, length: 60 });
  await asha.open('/');
  const shelf = page.getByRole('region', { name: 'Continue' });
  await expect(shelf.getByRole('link', { name: 'Halfway' })).toHaveAttribute('href', `/watch/${video?.key}`);
  await choose(page, 'Halfway', 'Take off Continue');
  await expect(shelf).toBeHidden();
  expect((await asha.call(library.videos, { in: 'mine' })).videos).toHaveLength(1);
});

test('a link another app shares is added with one tap [Q-495]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const [link] = links(world, asha, ['Shared']);
  await asha.open(`/share?${new URLSearchParams({ title: 'A film', text: `Look at this ${link}` })}`);
  await expect(page.getByRole('dialog').getByText('Link to a video', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add to Library' }).click();
  await expect(page.getByText('Added 1 video to your Library')).toBeVisible();
});
