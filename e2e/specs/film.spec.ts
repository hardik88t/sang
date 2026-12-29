// A film in a room: everyone sees the same second, whatever someone does and whatever the line does.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { makeFilm } from '../kit/film.ts';
import { FAR } from '../kit/line.ts';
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
  putOn,
  second,
  settled,
  shows,
  wake,
} from '../kit/watching.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('button', { name });
const line = (page: Page) => page.getByRole('slider', { name: 'Place in the film' });
const link = (world: World, name: string, seconds = 60, kbps = 400) =>
  world.films.add(name, makeFilm({ seconds, kbps }).file);

async function box(it: Locator) {
  const found = await it.boundingBox();
  if (!found) throw new Error('Not on this page');
  return found;
}

/** Two people in a room, with a film on. */
async function together(world: World, a: Person, b: Person, name: string, seconds?: number, kbps?: number) {
  const { id } = await a.makeRoom();
  await Promise.all([a, b].map((who) => who.open(`/r/${id}`)));
  await putOn(a, link(world, name, seconds, kbps));
  for (const { page } of [a, b]) await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  return id;
}

/** At a place on the film's line, from 0 to 1. */
async function pressLine(page: Page, part: number) {
  const box = await line(page).boundingBox();
  if (!box) throw new Error('No line');
  const at = { x: box.x + box.width * part, y: box.y + box.height / 2 };
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

test('a pasted link plays for both, and pause and seek move both [Q-512] [Q-516]', async ({ world, person }) => {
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
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const silent = Promise.withResolvers<void>();
  // Big enough that its end isn't there yet.
  await together(world, asha, ravi, 'Slow-boat.mp4', 120, 4_000);
  await ravi.page.route('**/Slow-boat.mp4', async (route) => {
    await silent.promise;
    await route.continue();
  });
  await wake(asha.page);
  await pressLine(asha.page, 0.8);
  await expect(asha.page.getByText(`Waiting for ${ravi.name}`)).toBeVisible();
  expect(await plays(asha.page)).toBe(false);
  await expect(ravi.page.getByText('The others wait while it loads here')).toBeVisible();
  silent.resolve();
  for (const { page } of [asha, ravi]) await expect.poll(() => plays(page), { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
});

test('alone in a room, a film that stops coming only says that it loads', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { id } = await asha.makeRoom();
  await asha.open(`/r/${id}`);
  await putOn(asha, link(world, 'Slow-canoe.mp4', 120, 4_000));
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
  await putOn(asha, link(world, 'First-light.mp4', 8));
  await expect.poll(() => plays(asha.page)).toBe(true);
  await addToQueue(asha, link(world, 'Second-wind.mp4'));
  await asha.page.keyboard.press('Escape');
  await ravi.open(`/r/${id}`);
  await wake(ravi.page);
  await button(ravi.page, 'Queue, 1 waiting').first().click();
  const queue = ravi.page.getByRole('complementary', { name: 'Beside the film' });
  await expect(queue.getByRole('region', { name: 'Next' }).getByText('Second-wind')).toBeVisible();
  for (const { page } of [asha, ravi])
    await expect(page.getByText('Second-wind').first()).toBeVisible({ timeout: 15_000 });
  await expect(queue.getByText('Nothing comes after this yet.')).toBeVisible({
    timeout: 15_000,
  });
  await expect.poll(() => second(ravi.page)).toBeGreaterThan(1);
  await expect.poll(async () => (await apart(asha.page, ravi.page)).p95).toBeLessThan(120);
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
  const holiday = { ...makeFilm({ seconds: 30 }) };
  await asha.page
    .getByLabel('A film from this device')
    .setInputFiles({ name: 'Holiday.mp4', mimeType: 'video/mp4', buffer: await readFile(holiday.file) });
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

test('a room’s address brings a video along, once', async ({ world, person }) => {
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

test('a second device of one’s own shows no film, and still moves it [Q-104]', async ({ world, person }) => {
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

test.describe('with a finger', () => {
  test.skip(({ isMobile }) => !isMobile, 'A phone only');

  test('near the film’s edge a tap brings the controls, and moves nobody', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Tightrope.mp4', 120));
    const settings = button(page, 'Film settings');
    await expect.poll(() => shows(settings)).toBe(false);
    await pressLine(page, 0.6);
    await expect.poll(() => shows(settings)).toBe(true);
    expect(await second(page)).toBeLessThan(20);
    // Now that it can be seen, a tap on the line goes there.
    await pressLine(page, 0.6);
    await expect.poll(() => second(page)).toBeGreaterThan(70);
  });

  test('a button that can’t be seen can’t be pressed: the tap brings the controls', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Tightrope.mp4', 120));
    const settings = button(page, 'Film settings');
    const box = await settings.boundingBox();
    if (!box) throw new Error('No film settings on this page');
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Asked of the page itself: a sheet that opens a moment later would be missed by looking for it.
    const pressable = () => page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('button'), at);
    await expect.poll(() => shows(settings)).toBe(false);
    expect(await pressable()).toBe(false);
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(() => shows(settings)).toBe(true);
    expect(await pressable()).toBe(true);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test.describe('with a keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'A laptop only');

  test('keys work, also while a message shows, and not while one types', async ({ world, person }) => {
    const asha = await person('asha');
    const { page } = asha;
    const { id } = await asha.makeRoom();
    await asha.open(`/r/${id}`);
    await putOn(asha, link(world, 'Clockwork.mp4', 120));
    await expect.poll(() => second(page)).toBeGreaterThan(1);
    await addToQueue(asha, link(world, 'Second-hand.mp4'));
    await expect(page.getByText('In the queue: Second-hand')).toBeVisible();
    await page.getByRole('searchbox').press('k');
    expect(await plays(page)).toBe(true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('searchbox')).toBeHidden();
    await page.keyboard.press('k');
    await expect.poll(() => plays(page)).toBe(false);
    await page.keyboard.press('5');
    await expect.poll(() => second(page)).toBeGreaterThan(59);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => second(page)).toBeLessThan(56);
    await page.keyboard.press('>');
    await expect(button(page, /Playing at 1.25×/)).toBeVisible();
    await page.keyboard.press('m');
    await expect.poll(async () => (await film(page)).silent).toBe(true);
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keys' })).toBeVisible();
  });
});
