// The queue as one list for everyone in the room: where one is in it, going back in it, and what takes its place.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { comeIn } from '../kit/room.ts';
import { expect, test, type World } from '../kit/test.ts';
import { addToQueue, choose, filmProblems, openAdd, plays, pressLine, runsPast, wake } from '../kit/watching.ts';

const { library, playlists } = routes;
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const rows = (page: Page) => page.getByRole('list', { name: 'Queue', exact: true }).getByRole('listitem');

async function playlistOf(who: Person, world: World, name: string, names: string[]) {
  const links = names.map((film) => world.films.add(`${who.name}/${film}.mp4`, makeFilm('one minute').file));
  const { videos } = await who.call(library.add, { links });
  return who.call(playlists.create, { name, keys: videos.map(({ key }) => key) });
}
async function openQueue({ page }: Person) {
  await wake(page);
  await page
    .getByRole('main')
    .getByRole('button', { name: /^Queue/ })
    .first()
    .click();
  await expect(rows(page).first()).toBeVisible();
}
/** They all see these in this order, with this one on, and it plays. */
async function see(people: Person[], names: string[], on: string) {
  for (const { page } of people) {
    await expect(rows(page)).toHaveText(
      names.map((name) => new RegExp(`${name}${name === on ? 'Playing now' : 'Added'}`)),
    );
    await expect(page.getByRole('heading', { name: `Queue ${names.indexOf(on) + 1} / ${names.length}` })).toBeVisible();
    await expect.poll(() => plays(page)).toBe(true);
  }
}
const press = ({ page }: Person, name: string) =>
  rows(page).filter({ hasText: name }).getByRole('button').first().click();
/** Add videos, with this playlist in it. */
async function showList({ page }: Person, id: string) {
  await openAdd(page);
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await sheet.getByRole('combobox', { name: 'From' }).selectOption(id);
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
}

test('a playlist stays one list for both, and another one asks before it takes its place', async ({
  world,
  person,
}) => {
  test.setTimeout(90_000); // an evening in one room, a dozen films opened one after the other
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const both = [asha, ravi];
  const sea = ['Anchor', 'Buoy', 'Coral', 'Delta', 'Ebb'];
  const { id } = await playlistOf(asha, world, 'By the sea', sea);
  const hills = await playlistOf(asha, world, 'In the hills', ['Glen', 'Heath']);
  await comeIn((await asha.makeRoom()).id, asha, ravi);

  await showList(asha, id);
  await runsPast(0, asha.page, ravi.page);
  for (const who of both) await openQueue(who);
  await see(both, sea, 'Anchor');

  // Further on, and back: only the place in it moves.
  await press(asha, 'Delta');
  await see(both, sea, 'Delta');
  expect(await filmProblems(asha.page)).toEqual([]);
  await press(ravi, 'Buoy');
  await see(both, sea, 'Buoy');

  // One by hand goes to the end.
  await addToQueue(ravi, world.films.add(`${ravi.name}/Ferry.mp4`, makeFilm('one minute').file));
  await ravi.page.keyboard.press('Escape');
  await see(both, [...sea, 'Ferry'], 'Buoy');

  // Another playlist: nothing changes before they said what they want.
  await showList(asha, hills.id);
  const choice = asha.page.getByRole('dialog', { name: 'In the hills' });
  await expect(choice.getByText('It replaces the queue (4 videos waiting)')).toBeVisible();
  await choice.getByRole('button', { name: 'Add all to the queue' }).click();
  await asha.page.keyboard.press('Escape');
  await see(both, [...sea, 'Ferry', 'Glen', 'Heath'], 'Buoy');

  await showList(asha, hills.id);
  await choice.getByRole('button', { name: 'Play all for everyone' }).click();
  await see(both, ['Glen', 'Heath'], 'Glen');

  // A page that loads again finds it as it is, and the end of a film moves on in it.
  await ravi.page.reload();
  await openQueue(ravi);
  await see(both, ['Glen', 'Heath'], 'Glen');
  await wake(asha.page);
  await pressLine(asha.page, 0.97);
  await see(both, ['Glen', 'Heath'], 'Heath');
});

test('any row can be moved, and a playlist begun in its middle has all of it', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const names = ['Anchor', 'Buoy', 'Coral', 'Delta'];
  const { id } = await playlistOf(asha, world, 'By the sea', names);
  await comeIn((await asha.makeRoom()).id, asha);
  await openAdd(page);
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await sheet.getByRole('combobox', { name: 'From' }).selectOption(id);
  await sheet.getByRole('listitem').filter({ hasText: 'Coral' }).getByRole('button').first().click();
  await runsPast(0, page);
  await openQueue(asha);
  await see([asha], names, 'Coral');
  await button(page, /^Move Anchor/).press('ArrowDown');
  await see([asha], ['Buoy', 'Anchor', 'Coral', 'Delta'], 'Coral');
  await button(page, 'More for Buoy').click();
  await choose(page, 'Play it next');
  await see([asha], ['Anchor', 'Coral', 'Buoy', 'Delta'], 'Coral');
});

test('a link in the chat asks too while others wait', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await playlistOf(asha, world, 'By the sea', ['Anchor', 'Buoy']);
  await comeIn((await asha.makeRoom()).id, asha);
  await showList(asha, id);
  await runsPast(0, page);
  const text = page.getByRole('textbox', { name: 'Chat message' });
  await text.fill(world.films.add(`${asha.name}/Ferry.mp4`, makeFilm('one minute').file));
  await text.press('Enter');
  await page.getByRole('log', { name: 'Chat' }).getByRole('button', { name: 'Play', exact: true }).click();
  const choice = page.getByRole('dialog', { name: 'Play it now, or add it to the queue?' });
  await expect(choice.getByText('It replaces the queue (1 video waiting)')).toBeVisible();
  await choice.getByRole('button', { name: 'Play it now for everyone' }).click();
  await expect(choice).toHaveCount(0);
  await openQueue(asha);
  await see([asha], ['Ferry'], 'Ferry');
});

test('beside the film of a phone on its side there is room for the names', async ({ world, person, isMobile }) => {
  test.skip(!isMobile, 'A phone only');
  const asha = await person('asha');
  const { page } = asha;
  const names = ['Lighthouse', 'Saltwind', 'Harbour'];
  const { id } = await playlistOf(asha, world, 'By the sea', names);
  await comeIn((await asha.makeRoom()).id, asha);
  await page.setViewportSize({ width: 839, height: 412 });
  await showList(asha, id);
  await runsPast(0, page);
  await openQueue(asha);
  await press(asha, 'Saltwind');
  await expect(rows(page).nth(1)).toContainText('Playing now');
  await expect(page.getByRole('heading', { name: 'Queue 2 / 3' })).toBeVisible();
  // Each name on a line of its own: a word cut in two would take a second one.
  for (const name of names)
    expect((await rows(page).getByText(name, { exact: true }).first().boundingBox())?.height).toBeLessThan(30);
  expect(await filmProblems(page)).toEqual([]);
});
