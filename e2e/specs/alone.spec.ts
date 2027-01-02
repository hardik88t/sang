// Watching alone: from the Library to the film, on in the corner, and from there into a room.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { type FilmName, makeFilm } from '../kit/film.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import { choose, filmProblems, plays, runsPast, second, shows, wake } from '../kit/watching.ts';

const { library, playlists, films } = routes;

/** Their Library with these films in it. */
async function has(who: Person, world: World, names: string[], film: FilmName = 'one minute') {
  const links = names.map((name) => world.films.add(`${who.name}/${name}.mp4`, makeFilm(film).file));
  return (await who.call(library.add, { links })).videos;
}
async function playlistOf(who: Person, world: World, name: string, names: string[], film?: FilmName) {
  const videos = await has(who, world, names, film);
  const { id } = await who.call(playlists.create, { name, keys: videos.map((video) => video.key) });
  return { id, videos };
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const waiting = (page: Page) => page.getByRole('list', { name: 'Queue' }).locator('li[aria-current] ~ li');
/** The queue is under the film on a phone, and behind its button on a laptop. */
async function openQueue(page: Page) {
  const [first, button] = [waiting(page).first(), page.getByRole('button', { name: /^Queue/ })];
  await wake(page);
  // On an upright phone it lies under the film, and has no button.
  await expect(first.or(button)).toBeVisible();
  if (await button.isVisible()) await button.click();
}

test('plays from where they left it, and a page that loads again goes on at the same second [Q-389]', async ({
  world,
  person,
}) => {
  const asha = await person('asha');
  const { page } = asha;
  const [film] = await has(asha, world, ['Harbour']);
  await asha.call(films.progress, { key: film?.key ?? '', at: 20, length: 60 });
  await asha.open('/library?tab=videos');
  await page.getByRole('link', { name: 'Harbour' }).first().click();
  await expect.poll(() => second(page)).toBeGreaterThan(20);
  expect(await second(page)).toBeLessThan(24);
  await expect(heading(page, 'Harbour')).toBeAttached();

  // Further than what is kept already.
  await expect.poll(() => second(page)).toBeGreaterThan(22);
  await wake(page);
  await button(page, 'Pause').click();
  await expect.poll(() => plays(page)).toBe(false);
  const at = await second(page);
  await page.reload();
  await expect.poll(async () => Math.abs((await second(page)) - at)).toBeLessThan(0.3);
  expect(await plays(page)).toBe(false);
  // Closing the page kept the place, for every device they have: its whole second, of a place up to 0.3 s from `at`.
  const kept = async () => (await asha.call(films.open, { key: film?.key ?? '' })).at;
  await expect.poll(async () => Math.abs((await kept()) + 0.5 - at)).toBeLessThan(0.85);
});

test('the rest of a playlist comes after, and the address follows the film [Q-390]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id, videos } = await playlistOf(asha, world, 'Rainy days', ['One', 'Two', 'Three'], 'eight seconds');
  const [, two, three] = videos;
  await asha.open(`/watch/${two?.key}?list=${id}`);
  await expect(heading(page, 'Two')).toBeAttached();
  await openQueue(page);
  await expect(waiting(page)).toHaveCount(1);
  await expect(page).toHaveURL(new RegExp(`/watch/${two?.key}$`));
  await expect(heading(page, 'Three')).toBeAttached({ timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`/watch/${three?.key}$`));
});

test('goes on in the corner of another page, and stops there [Q-392]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await has(asha, world, ['Harbour', 'Lighthouse']);
  await asha.open('/library?tab=videos');
  await page.getByRole('link', { name: 'Harbour' }).first().click();
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await wake(page);
  await button(page, 'Keep watching in a corner').click();
  await expect(page).toHaveURL(/\/library/);
  const small = page.getByRole('region', { name: 'Harbour' });
  await expect(small).toBeVisible();
  const at = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(at + 1);
  expect(await filmProblems(page)).toEqual([]);

  // Another one takes its place.
  await page.getByRole('link', { name: 'Lighthouse' }).first().click();
  await expect(heading(page, 'Lighthouse')).toBeAttached();
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await wake(page);
  await button(page, 'Keep watching in a corner').click();
  await page.getByRole('button', { name: 'Back to the film' }).click();
  await expect(heading(page, 'Lighthouse')).toBeAttached();
  await page.goBack();
  await button(page, 'Stop watching').click();
  await expect(page.locator('[data-film]')).toHaveCount(0);
});

test('a slow film never replaces one picked after it [Q-391]', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  const [slow] = await has(asha, world, ['Harbour', 'Lighthouse']);
  const answer = Promise.withResolvers<void>();
  await page.route(`**/api/films/${slow?.key}/open`, async (route) => {
    await answer.promise;
    await route.continue();
  });
  await asha.open('/library?tab=videos');
  await page.getByRole('link', { name: 'Harbour' }).first().click();
  await expect(heading(page, 'Watching alone')).toBeAttached();
  await page.goBack();
  await page.getByRole('link', { name: 'Lighthouse' }).first().click();
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  const late = page.waitForResponse(`**/api/films/${slow?.key}/open`);
  answer.resolve();
  await late;
  const at = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(at + 1);
  await expect(heading(page, 'Lighthouse')).toBeAttached();
});

test('a film that isn’t there any more says so', async ({ person }) => {
  const asha = await person('asha');
  const { page } = asha;
  await asha.open('/watch/aaaaaaaaaaaaaaaa');
  await expect(page.getByText('This video isn’t there, or isn’t shared with you')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Library' })).toBeVisible();
  expect(await filmProblems(page)).toEqual([]);
});

/** Two are in a room and watch Harbour. One of them picks other films in the Library meanwhile. */
async function picksInARoom(world: World, asha: Person, ravi: Person) {
  const { page } = asha;
  const [first, ...others] = await has(asha, world, ['Harbour', 'Lighthouse', 'Ferry']);
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}?add=${first?.key}`);
  await ravi.open(`/r/${id}`);
  await runsPast(1, page, ravi.page);
  const pick = async (name: string) => {
    await wake(page);
    await button(page, 'Keep watching in a corner').click();
    await page.evaluate(
      (to) => {
        history.pushState(null, '', to);
        dispatchEvent(new PopStateEvent('popstate'));
      },
      `/watch/${others.find(({ title }) => title === name)?.key}`,
    );
    await expect(page.getByRole('heading', { level: 1, name: /^You are in/ })).toBeVisible();
  };
  return { id, pick };
}

test('in a room, a film picked in the Library changes nothing before they say how', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const { pick } = await picksInARoom(world, asha, ravi);
  await pick('Lighthouse');
  await expect(page.getByRole('heading', { name: 'Lighthouse' })).toBeVisible();
  expect(await filmProblems(page)).toEqual([]);
  await button(page, 'Add it to the room’s queue').click();
  await expect(page.getByText('In the queue: Lighthouse')).toBeVisible();
  expect(await plays(ravi.page)).toBe(true);
});

test('in a room, a film picked in the Library goes on for everyone, or for them alone', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const { id, pick } = await picksInARoom(world, asha, ravi);
  await pick('Ferry');
  await button(page, 'Play it now for everyone').click();
  await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
  await expect(ravi.page.getByText('Ferry').first()).toBeVisible();

  await pick('Lighthouse');
  await button(page, 'Leave the room and watch alone').click();
  await expect(heading(page, 'Lighthouse')).toBeAttached();
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await expect(ravi.page.getByText('Ferry').first()).toBeVisible();
});

test('goes into a new room from the same second, with what comes next, and leaves nothing behind for another [Q-394]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const { id, videos } = await playlistOf(asha, world, 'Rainy days', ['One', 'Two']);
  await asha.open(`/watch/${videos[0]?.key}?list=${id}&at=30`);
  await expect.poll(() => second(page)).toBeGreaterThan(30);
  await wake(page);
  await expect.poll(() => shows(button(page, 'Film settings'))).toBe(true);
  await button(page, 'Watch together').click();
  await expect(page.getByRole('dialog', { name: 'Watch together' })).toBeVisible();
  expect(await filmProblems(page)).toEqual([]);
  await button(page, 'New room').click();
  await expect(page).toHaveURL(/\/r\/[^/?]+$/);
  await expect(heading(page, 'One')).toBeAttached(); // the room has the film's name
  await expect.poll(() => second(page)).toBeGreaterThan(31);
  expect(await second(page)).toBeLessThan(45);

  await ravi.open(new URL(page.url()).pathname);
  await expect.poll(() => second(ravi.page)).toBeGreaterThan(31);
  await expect(ravi.page.getByRole('button', { name: 'Queue, 1 waiting' })).toBeAttached();
  await asha.open(`/r/${(await asha.makeRoom('Another')).id}`);
  await expect(page.getByRole('button', { name: 'Paste a link' })).toBeVisible();
});

test('into a room where others watch, it waits in the queue until someone says otherwise', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const [mine] = await has(asha, world, ['Harbour']);
  const [his] = await has(ravi, world, ['Ferry']);
  const { id } = await ravi.makeRoom('Harbour club');
  await asha.open(`/r/${id}`); // so it's among her rooms
  await ravi.open(`/r/${id}?add=${his?.key}`);
  await runsPast(1, ravi.page);
  await asha.open(`/watch/${mine?.key}`);
  await runsPast(1, page);
  await wake(page);
  await button(page, 'Watch together').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Harbour club' }).click();
  await expect(page.getByText('In the queue: Harbour')).toBeVisible();
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await expect(ravi.page.getByRole('button', { name: 'Queue, 1 waiting' })).toBeAttached();
  await button(page, 'Play it now').click();
  await expect(ravi.page.getByText('Harbour').first()).toBeVisible();
});

test('everybody can use it', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id, videos } = await playlistOf(asha, world, 'Rainy days', ['One', 'Two', 'Three']);
  await asha.open(`/watch/${videos[0]?.key}?list=${id}`);
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await openQueue(page);
  await expect(waiting(page)).toHaveCount(2);
  await wake(page);
  await button(page, 'Pause').click();
  expect(await filmProblems(page)).toEqual([]);
  await page.getByRole('main').getByRole('button', { name: 'More for One' }).click();
  await choose(page, 'Stop watching');
  await expect(page.locator('[data-film]')).toHaveCount(0);
});
