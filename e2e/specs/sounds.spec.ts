// Sound people bring to a film themselves, such as another language.
import type { Page } from '@playwright/test';
import { routes } from '@sang/protocol';
import { problemsOn } from '../kit/access.ts';
import { hasFilm, isWhole, settles } from '../kit/device.ts';
import { makeFilm } from '../kit/film.ts';
import { Phone } from '../kit/phone.ts';
import { toneOf } from '../kit/sound.ts';
import { expect, test } from '../kit/test.ts';
import { choose, film, plays, wake } from '../kit/watching.ts';

const { library, sounds } = routes;
const wav = (name: string, seconds: number) => ({ name, mimeType: 'audio/wav', buffer: toneOf(seconds) });
const bring = (page: Page, ...files: ReturnType<typeof wav>[]) =>
  page.getByLabel('Add a sound track').setInputFiles(files);
const part = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Sound' }) });

/** The player beside the film's own, which plays a sound track. */
const beside = (page: Page) =>
  page.evaluate(() => {
    const sound = [...document.querySelectorAll('audio')].find((one) => one.src.includes('/media/'));
    return sound && !sound.paused ? sound.currentTime : null;
  });
/** How far it is from the picture, in seconds. Asked at once: between two questions a busy machine lets the film run on. */
const apart = (page: Page) =>
  page.evaluate(() => {
    const sound = [...document.querySelectorAll('audio')].find((one) => one.src.includes('/media/'));
    const picture = document.querySelector<HTMLVideoElement>('[data-film] video');
    return sound && picture ? Math.abs(sound.currentTime - picture.currentTime) : Number.POSITIVE_INFINITY;
  });
/** How many of them are on this device. */
const tracks = (page: Page) =>
  page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith('sang:film:'));
    const all = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return all.flat().filter(({ url }) => url.includes('/media/')).length;
  });
async function hear(page: Page, name: string | RegExp) {
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: 'Film settings' }).click();
  await choose(page, /^Sound track/);
  await page.getByRole('radio', { name }).click();
  await page.keyboard.press('Escape');
}

test('a YouTube video gets another language, which everyone in the room can pick [Q-274, Q-276, Q-424]', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha'), await person('ravi')];
  const { page } = asha;
  const { id } = await asha.makeRoom();
  const link = world.youtube.link(world.youtube.video('Harbour song', makeFilm('one minute')));
  const { videos } = await asha.call(library.add, { links: [link] });
  await asha.open(`/video/${videos[0]?.key}`);
  // A video from YouTube is never copied.
  await expect(page.getByRole('heading', { name: 'Sound' })).toBeVisible();
  for (const name of ['Keep a copy', 'Download']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await bring(page, wav('Harbour_Hindi.wav', 60));
  await expect(part(page)).toContainText('Harbour Hindi');
  await expect(part(page)).toContainText('5.8 MB');
  await asha.open(`/video/${videos[0]?.key}`);
  await expect(part(page)).toContainText('Harbour Hindi');
  expect(await problemsOn(page)).toEqual([]);

  await page.getByRole('button', { name: 'Watch in a room' }).click();
  // By its address: another test's public room can have the same name.
  await page.getByRole('dialog').locator(`a[href^="/r/${id}"]`).click();
  await ravi.open(`/r/${id}`);
  const youTube = ravi.page.frameLocator('iframe[src*="youtube-nocookie"]').locator('video');
  await expect.poll(() => youTube.evaluate((it: HTMLVideoElement) => it.currentTime)).toBeGreaterThan(1);
  await hear(ravi.page, 'Harbour Hindi');
  await expect.poll(() => beside(ravi.page)).toBeGreaterThan(0);
  await expect.poll(() => youTube.evaluate((it: HTMLVideoElement) => it.muted)).toBe(true);
  // In step, as near as YouTube says where it is.
  await expect
    .poll(async () => {
      const [sound, picture] = await Promise.all([
        beside(ravi.page),
        youTube.evaluate((it: HTMLVideoElement) => it.currentTime),
      ]);
      return Math.abs((sound ?? 0) - picture);
    })
    .toBeLessThan(0.4);
  expect(await beside(page)).toBeNull();

  await asha.open(`/video/${videos[0]?.key}`);
  await page.getByRole('button', { name: 'Remove the track Harbour Hindi' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(part(page)).not.toContainText('Harbour Hindi');
});

test('says why a file isn’t taken, and goes on by itself where the connection broke [Q-275]', async ({
  world,
  person,
}) => {
  // Without the service worker, which `route` doesn't see through.
  const asha = await person('asha', { keeps: false });
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await bring(page, { name: 'Hindi.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('<!doctype html>') });
  await expect(page.getByText('That isn’t a sound file Sang can play').first()).toBeVisible();
  await expect(part(page).getByRole('status')).toHaveCount(0);

  // The second piece of three doesn't get through.
  let cut = true;
  await page.route('**/api/sounds/*/pieces/1', (route) => (cut ? route.abort() : route.continue()));
  await bring(page, wav('Tamil.wav', 100));
  await expect(part(page)).toContainText(/Sending.*66%/);
  cut = false;
  await expect(part(page).getByRole('button', { name: 'Remove the track Tamil' })).toBeVisible();
  const { sounds: there } = await asha.call(sounds.get, { key });
  expect(there).toMatchObject([{ label: 'Tamil', bytes: 44 + 100 * 96_000 }]);
});

test('a downloaded film has its other languages without a connection', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await bring(page, wav('Hindi.wav', 30));
  await expect(part(page).getByRole('button', { name: 'Remove the track Hindi' })).toBeVisible();
  await settles(asha);
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect.poll(() => isWhole(page), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => tracks(page)).toBe(1);

  asha.line.set('cut');
  await page.goto('about:blank');
  await asha.open(`/watch/${key}`);
  await expect.poll(() => plays(page)).toBe(true);
  await hear(page, 'Hindi');
  await expect.poll(() => beside(page)).toBeGreaterThan(0);
  expect((await film(page)).silent).toBe(true);
  await expect.poll(() => apart(page)).toBeLessThan(0.3);
});

test('in the app too: it saves the film, and the page what belongs to it', async ({ world, person }) => {
  const asha = await person('asha');
  const { page } = asha;
  const { key } = await hasFilm(asha, world, 'Harbour');
  const { version } = await asha.call(routes.films.open, { key });
  const saved = { key, version, title: 'Harbour', state: 'saving', have: 0, size: 100, ranges: [] };
  const phone = await Phone.around(page, {
    'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['save-films'] },
    'films.list': { films: [], free: 5e9 },
    'films.save': saved,
  });
  await asha.open(`/video/${key}`);
  await bring(page, wav('Hindi.wav', 30));
  await expect(part(page).getByRole('button', { name: 'Remove the track Hindi' })).toBeVisible();
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect.poll(() => phone.asked('films.save')).toMatchObject({ key, version });
  expect(await tracks(page)).toBe(0);
  await phone.tell('film', { ...saved, state: 'done', have: 100, ranges: [[0, 100]] });
  await expect.poll(() => tracks(page)).toBe(1);
});

test('on a device two people share, each hears without a connection what was theirs to hear', async ({
  world,
  person,
}) => {
  const [asha, ravi] = [await person('asha', { signedOut: true }), await person('ravi', { signedOut: true })];
  const { page } = asha;
  const become = async ({ name, password }: typeof asha) => {
    // An open page begins anew when its person goes, and that would come between the test and the next page it opens.
    await page.goto('about:blank');
    await asha.call(routes.auth.signIn, { username: name, password });
  };
  const watch = async () => {
    await page.goto('about:blank');
    await asha.open(`/watch/${key}`);
    await expect.poll(() => plays(page)).toBe(true);
  };

  await become(asha);
  const { key } = await hasFilm(asha, world, 'Harbour');
  await asha.open(`/video/${key}`);
  await bring(page, wav('Hindi.wav', 30));
  await expect(part(page).getByRole('button', { name: 'Remove the track Hindi' })).toBeVisible();
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect.poll(() => isWhole(page), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => tracks(page)).toBe(1);

  await become(ravi);
  await hasFilm(asha, world, 'Harbour');
  await watch();
  await settles({ page, name: ravi.name });
  asha.line.set('cut');
  await watch();
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: 'Film settings' }).click();
  await choose(page, /^Sound track/);
  await expect(page.getByRole('radio')).not.toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Hindi' })).toHaveCount(0);

  asha.line.set('open');
  await become(asha);
  await asha.open('/');
  await settles(asha);
  asha.line.set('cut');
  await watch();
  await hear(page, 'Hindi');
  await expect.poll(() => beside(page)).toBeGreaterThan(0);
});
