// A film in a room: everyone sees the same second, whatever someone does and whatever the line does.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { type FilmName, makeFilm } from '../kit/film.ts';
import { FAR, SLOW_4G } from '../kit/line.ts';
import type { Person } from '../kit/person.ts';
import { expect, test, type World } from '../kit/test.ts';
import {
  addToQueue,
  apart,
  choose,
  film,
  filmProblems,
  openAdd,
  plays,
  pressLine,
  putOn,
  runsPast,
  second,
  settled,
  wake,
} from '../kit/watching.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('button', { name });
const link = (world: World, name: string, film: FilmName = 'one minute') => world.films.add(name, makeFilm(film).file);

async function box(it: Locator) {
  const found = await it.boundingBox();
  if (!found) throw new Error('Not on this page');
  return found;
}

/** Two people in a room, with a film on. */
async function together(world: World, a: Person, b: Person, name: string, film?: FilmName) {
  const { id } = await a.makeRoom();
  await Promise.all([a, b].map((who) => who.open(`/r/${id}`)));
  await putOn(a, link(world, name, film));
  await runsPast(0.5, a.page, b.page);
  return id;
}

test('a pasted link plays for both, and pause and seek move both [Q-440, Q-443] [Q-512] [Q-516]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { line: FAR })]);
  await together(world, asha, ravi, 'Evening-train.mp4');
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);

  await wake(ravi.page);
  await pressLine(ravi.page, 0.5);
  for (const { page } of [asha, ravi]) await expect.poll(() => second(page)).toBeGreaterThan(29);
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);

  await wake(ravi.page);
  await button(ravi.page, 'Pause for everyone').click();
  for (const { page } of [asha, ravi]) await expect.poll(() => plays(page)).toBe(false);
  await expect.poll(async () => Math.abs((await second(asha.page)) - (await second(ravi.page)))).toBeLessThan(0.1);
  await wake(asha.page);
  await button(asha.page, 'Play for everyone').click();
  for (const { page } of [asha, ravi]) await expect.poll(() => plays(page)).toBe(true);
});

test('someone whose film stops coming is waited for [Q-439]', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { keeps: false })]);
  const silent = Promise.withResolvers<void>();
  await together(world, asha, ravi, 'Slow-boat.mp4', 'two heavy minutes');
  await ravi.page.route('**/Slow-boat.mp4', async (route) => {
    await silent.promise;
    await route.continue();
  });
  await wake(asha.page);
  await pressLine(asha.page, 0.8);
  await expect(asha.page.getByText(`Waiting for ${ravi.name}`)).toBeVisible();
  expect(await plays(asha.page)).toBe(false);
  await expect(ravi.page.getByText('Loading here. The others wait')).toBeVisible();
  silent.resolve();
  for (const { page } of [asha, ravi]) await expect.poll(() => plays(page), { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
});

test('alone in a room, a film that stops coming only says that it loads', async ({ world, person }) => {
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Slow-canoe.mp4', 'two heavy minutes'));
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await page.route('**/Slow-canoe.mp4', () => {}); // never answered
  await wake(page);
  await pressLine(page, 0.8);
  await expect(page.getByText('Loading', { exact: true })).toBeVisible();
  await expect(page.getByText('The others wait')).toHaveCount(0);
});

test('a playlist comes into a room without its hidden videos', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const links = ['Reef.mp4', 'Lagoon.mp4', 'Atoll.mp4'].map((name) => link(world, name));
  const { videos } = await asha.call(routes.library.add, { links });
  const keys = videos.map((video) => video.key);
  const { id: list } = await asha.call(routes.playlists.create, { name: 'Islands', keys });
  await asha.call(routes.playlists.hide, { id: list, keys: keys.slice(0, 1), hidden: true });
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await openAdd(page);
  await page.getByLabel('From', { exact: true }).selectOption(list);
  const sheet = page.getByRole('dialog', { name: 'Add videos' });
  await expect(sheet.getByRole('listitem')).toHaveCount(2);
  await sheet.getByRole('button', { name: 'Play all for everyone' }).click();
  await expect(page.getByText('Lagoon').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Queue, 1 waiting' })).toBeAttached();
  await expect(page.getByText('Reef')).toHaveCount(0);
});

test('without a connection the film goes on, and is in step after [Q-513]', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await together(world, asha, ravi, 'Tunnel.mp4');
  // Enough of the film is there already; what breaks is the room.
  await expect.poll(async () => (await film(ravi.page)).second).toBeGreaterThan(2);
  ravi.line.set('cut');
  await expect(ravi.page.getByText('Connection lost')).toBeVisible();
  const at = await second(ravi.page);
  await expect.poll(() => second(ravi.page)).toBeGreaterThan(at + 2);
  expect(await plays(asha.page)).toBe(true);
  ravi.line.set('open');
  await expect(ravi.page.getByText('Connection lost')).toBeHidden({ timeout: 12_000 });
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
});

test('the queue goes on by itself, and someone who comes late sees what waits [Q-113]', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'First-light.mp4', 'eight seconds'));
  await expect.poll(() => plays(asha.page)).toBe(true);
  await addToQueue(asha, link(world, 'Second-wind.mp4'));
  await asha.page.keyboard.press('Escape');
  await ravi.open(`/r/${id}`);
  await wake(ravi.page);
  await button(ravi.page, 'Queue, 1 waiting').first().click();
  const queue = ravi.page.getByRole('complementary', { name: 'Beside the film' });
  const rows = queue.getByRole('list', { name: 'Queue' }).getByRole('listitem');
  await expect(rows).toHaveText([/First-light.*Playing now/, /Second-wind/]);
  for (const { page } of [asha, ravi])
    await expect(page.getByText('Second-wind').first()).toBeVisible({ timeout: 15_000 });
  // One list: nothing in it moves, only which one is on.
  await expect(rows).toHaveText([/First-light/, /Second-wind.*Playing now/], { timeout: 15_000 });
  await expect.poll(() => second(ravi.page)).toBeGreaterThan(1);
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
});

test('someone who comes late sees the film’s own picture until theirs is there', async ({ world, person }) => {
  test.setTimeout(60_000); // its two longest waits alone may take more than the usual half minute
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi', { line: SLOW_4G })]);
  const { page } = ravi;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Snow-line.mp4'));
  await wake(asha.page);
  await pressLine(asha.page, 0.3);
  await expect.poll(() => second(asha.page)).toBeGreaterThan(17);

  // Until it has a picture from where the others are, the film's own is over it: not black, nor its beginning.
  await page.addInitScript(() => {
    const seen = { bare: 0, there: false };
    Object.assign(window, { seen });
    let asked: HTMLVideoElement | null = null;
    let drawn = 0; // the last picture anyone saw of it, in seconds of the film
    const look = () => {
      const video = document.querySelector<HTMLVideoElement>('[data-film] video');
      if (video && asked !== video) {
        asked = video;
        asked.requestVideoFrameCallback(function again(_now, { mediaTime }) {
          drawn = mediaTime;
          video.requestVideoFrameCallback(again);
        });
      }
      if (video?.currentSrc && !document.querySelector('[data-cover]')) {
        // A picture stays while the film jumps on from it. One that is about to be drawn counts too.
        const next = video.readyState > 1 && !video.seeking ? video.currentTime : 0;
        if (Math.max(drawn, next) > 15) seen.there = true;
        else seen.bare++;
      }
      if (!seen.there) requestAnimationFrame(look);
    };
    look();
  });
  await ravi.open(`/r/${id}`);
  const seen = () => page.evaluate(() => (window as unknown as { seen: { bare: number; there: boolean } }).seen);
  await expect.poll(seen, { timeout: 15_000 }).toEqual({ bare: 0, there: true });
  await expect(page.locator('[data-cover]')).toHaveCount(0);
  // On a slow line the first picture can be a second behind. The film goes faster until that is made up for, by at most
  // an eighth, and needs no other jump.
  await expect.poll(async () => (await apart(asha.page, page)).p95, { timeout: 20_000 }).toBeLessThan(120);
});

test('the film goes on while the page around it changes', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Paper-boats.mp4'));
  await expect.poll(() => second(page)).toBeGreaterThan(1);
  await page.evaluate(() => {
    const video = document.querySelector('[data-film] video') as HTMLVideoElement;
    const seen = { starts: 0, stops: 0 };
    video.addEventListener('loadstart', () => seen.starts++);
    video.addEventListener('pause', () => seen.stops++);
    Object.assign(window, { seen, was: video });
  });
  const same = () =>
    page.evaluate(() => {
      const { seen, was } = window as unknown as { seen: object; was: Element };
      return { ...seen, same: was === document.querySelector('[data-film] video') };
    });
  await wake(page);
  await button(page, 'Keep watching in a corner').click();
  await expect(page.getByRole('region', { name: 'Film night' })).toBeVisible();
  await page.getByRole('link', { name: 'Rooms' }).first().click();
  await expect(page.getByRole('heading', { name: 'Rooms' }).first()).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole('main', { name: 'Film night' })).toBeVisible();
  await wake(page);
  await button(page, 'Fullscreen').click();
  await expect(button(page, 'Leave fullscreen')).toHaveCount(1);
  await page.keyboard.press('f');
  await expect(button(page, 'Fullscreen')).toHaveCount(1);
  expect(await same()).toEqual({ starts: 0, stops: 0, same: true });
  expect(await plays(page)).toBe(true);
});

test('a film that can’t play says why, and another one plays', async ({ world, person }) => {
  const asha = await person('asha');
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, world.films.add('Broken-cup.mp4', fileURLToPath(import.meta.url)));
  await expect(asha.page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 20_000 });
  await wake(asha.page);
  const why = await box(asha.page.getByRole('region', { name: 'This browser can’t play' }).getByRole('paragraph'));
  const play = await box(button(asha.page, 'Pause for everyone'));
  expect(play.y, 'the play button lies under the words, not on them').toBeGreaterThan(why.y + why.height);
  await asha.page.getByRole('button', { name: 'Pick another' }).click();
  await putOn(asha, link(world, 'Open-window.mp4'));
  await expect.poll(() => second(asha.page)).toBeGreaterThan(1);
  await expect(asha.page.getByRole('button', { name: 'Try again' })).toBeHidden();
});

test('a film from this device reaches a friend', async ({ person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((who) => who.open(`/r/${id}`)));
  await openAdd(asha.page);
  await asha.page.getByLabel('A film from this device').setInputFiles({
    name: 'Holiday.mp4',
    mimeType: 'video/mp4',
    buffer: await readFile(makeFilm('half a minute').file),
  });
  await expect.poll(async () => (await film(ravi.page)).width, { timeout: 15_000 }).toBeGreaterThan(100);
  await expect(ravi.page.getByText('Holiday').first()).toBeVisible();
  await wake(ravi.page);
  await button(ravi.page, 'Pause for everyone').click();
  await expect.poll(() => plays(asha.page)).toBe(false);
});

test('the film’s settings leave the film in sight', async ({ world, person, isMobile }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Window-seat.mp4'));
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await wake(page);
  await button(page, 'Film settings').click();
  const settings = page.getByRole('dialog', { name: 'Film settings' });
  await expect(settings).toBeVisible();
  await settled(page);
  const [film, sheet] = [await box(page.locator('[data-stage]')), await box(settings)];
  if (isMobile) expect(sheet.y).toBeGreaterThan(film.y + film.height);
  else {
    expect(sheet.width).toBeLessThan(film.width / 2);
    expect(film.x + film.width - sheet.x - sheet.width, 'at the film’s edge').toBeLessThan(24);
  }
  // Nothing darkens it: what lies on the film's corner is the film's own.
  expect(await page.evaluate(() => document.elementFromPoint(20, 100)?.closest('[class*=bg-scrim]'))).toBeNull();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
});

test('captions of one’s own show at their moment, here only', async ({ world, person }) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await together(world, asha, ravi, 'Whisper.mp4');
  await wake(asha.page);
  await button(asha.page, 'Film settings').click();
  await choose(asha.page, /^Captions/);
  await asha.page.getByLabel('Use a file from this device').setInputFiles({
    name: 'mine.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:01,000 --> 00:00:50,000\nHello <i>there</i>\n'),
  });
  await asha.page.keyboard.press('Escape');
  await expect(asha.page.getByText('Hello there')).toBeVisible();
  await expect(ravi.page.getByText('Hello there')).toHaveCount(0);
});

test('a room’s address brings a video along, once [Q-364]', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  const added = await asha.call(routes.library.add, { links: [link(world, 'Postcard.mp4'), link(world, 'Stamp.mp4')] });
  const [one, two] = added.videos;
  if (!one || !two) throw new Error('Not added');
  // Nothing is on, so it starts.
  await asha.open(`/r/${id}?add=${one.key}`);
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
  await asha.open(`/r/${id}?add=${two.key}`);
  await expect(page.getByText(`In the queue: ${two.title}`)).toBeVisible();
  await expect.poll(() => second(page)).toBeGreaterThan(1);
});

test('a second device of one’s own shows no film, and still moves it [Q-104, Q-106]', async ({ world, person }) => {
  const asha = await person('asha');
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Two-screens.mp4'));
  await expect.poll(() => plays(asha.page)).toBe(true);
  const other = await asha.context.newPage();
  await other.goto(asha.page.url());
  await other.getByRole('button', { name: 'Companion' }).click();
  await expect(other.getByText('Playing on your other device')).toBeVisible();
  expect(await other.locator('[data-film] video').count()).toBe(0);
  await wake(other);
  await button(other, 'Pause for everyone').click();
  await expect.poll(() => plays(asha.page)).toBe(false);
  await wake(other);
  await other.getByRole('button', { name: 'Play here', exact: true }).click();
  await expect.poll(async () => (await film(other)).width).toBeGreaterThan(0);
});

test('everybody can use what lies over the film', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Lighthouse.mp4'));
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await addToQueue(asha, link(world, 'Foghorn.mp4'));
  await expect(page.getByRole('listitem').filter({ hasText: 'Foghorn' })).toContainText('In the queue');
  await expect(page.getByText('In the queue: Foghorn')).toBeHidden({ timeout: 10_000 });
  expect(await filmProblems(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await wake(page);
  await button(page, 'Pause for everyone').click();
  await button(page, 'Queue, 1 waiting').first().click();
  expect(await filmProblems(page)).toEqual([]);
  await button(page, 'Film settings').click();
  await expect(page.getByRole('dialog', { name: 'Film settings' })).toBeVisible();
  expect(await filmProblems(page)).toEqual([]);
});
