// A film the page can't show, inside the Android app: the app's own player has it, and the room goes on as always.
import { makeFilm } from '../kit/film.ts';
import { Phone } from '../kit/phone.ts';
import { expect, test } from '../kit/test.ts';
import { line, plays, pressLine, putOn, runsPast, second, wake } from '../kit/watching.ts';

const track = { plays: true, usual: false };
const LOOK = {
  length: 120,
  picture: { codec: 'video/hevc', w: 640, h: 360, hdr: false, plays: true },
  sounds: [
    { ...track, n: 1, codec: 'audio/ac3', language: 'hi', channels: 6, usual: true },
    { ...track, n: 2, codec: 'audio/ac3', language: 'en', channels: 2 },
  ],
  captions: [{ ...track, n: 1, codec: 'application/x-subrip', language: 'en', kind: 'words', forced: false }],
};

test('plays in the app’s own player, on the room’s second, with the sounds and captions in its file', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const phone = await Phone.around(page, {
    'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['player'] },
    'player.look': LOOK,
  });
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((who) => who.open(`/r/${id}`)));
  const film = world.films.add('Paper-lantern.mkv', makeFilm('MKV with HEVC').file);
  await putOn(asha, film);

  await expect.poll(() => phone.asked('player.open')).toMatchObject({ at: 0, rate: 1 });
  const { turn, url } = (await phone.asked('player.open')) ?? {};
  expect(url).toMatch(/^https:\/\//);
  // The line only moves while it's to be seen.
  const place = async () => {
    await wake(page);
    return Number(await line(page).getAttribute('aria-valuenow'));
  };
  await expect.poll(place).toBeGreaterThan(1);
  // Its picture lies under the page: the app knows where, and nothing is painted there.
  await expect
    .poll(() => phone.asked('player.place'))
    .toMatchObject({ stage: { w: expect.any(Number) }, picture: { h: expect.any(Number) } });
  const { picture } = (await phone.asked('player.place')) as {
    picture: { x: number; y: number; w: number; h: number };
  };
  expect(picture.w / picture.h).toBeCloseTo(640 / 360, 1);
  const painted = page.evaluate(
    ([x, y]) =>
      document
        .elementsFromPoint(x, y)
        .filter((el) => !/, 0\)$|transparent/.test(getComputedStyle(el).backgroundColor))
        .map((el) => el.outerHTML.slice(0, 200)),
    [picture.x + picture.w / 2, picture.y + picture.h / 3] as const,
  );
  expect(await painted).toEqual([]);
  // The page's own player has nothing to do with it.
  expect(await plays(page)).toBe(false);
  expect(await second(page)).toBe(0);

  // Words come ahead of their time, and are drawn like any others.
  await wake(page);
  await page.getByRole('main').getByRole('button', { name: 'Film settings' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Captions/ })
    .click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect.poll(() => phone.asked('player.captions')).toEqual({ track: 1, delay: 0 });
  await phone.tell('player.words', { turn, track: 1, from: 0, text: 'The lantern is lit' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('The lantern is lit')).toBeVisible();

  await wake(page);
  await pressLine(page, 0.75);
  await expect.poll(async () => Number((await phone.asked('player.seek'))?.to)).toBeGreaterThan(80);
  await expect.poll(place).toBeGreaterThan(90);

  // A film the page plays by itself: the app's player is let go.
  expect(await phone.asked('player.close')).toBeUndefined();
  await putOn(asha, world.films.add('Harbour.mp4', makeFilm('one minute').file));
  await expect.poll(() => plays(page)).toBe(true);
  expect(await phone.asked('player.close')).toEqual({});
  expect(await phone.asked('player.place')).toEqual({});
  await expect(page.locator('html[data-under]')).toHaveCount(0);
});

test('a film whose pictures the page drops goes over to the app’s own player, and the room goes on', async ({
  world,
  person,
}) => {
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  const { page } = asha;
  const picture = { codec: 'video/avc', w: 640, h: 360, hdr: false, plays: true };
  const sounds = [{ ...track, n: 1, codec: 'audio/mp4a-latm', channels: 2, usual: true }];
  const phone = await Phone.around(page, {
    'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['player'] },
    'player.look': { length: 60, picture, sounds, captions: [] },
  });
  // A phone that shows two pictures of three.
  await page.addInitScript(() => {
    const real = HTMLVideoElement.prototype.getVideoPlaybackQuality;
    HTMLVideoElement.prototype.getVideoPlaybackQuality = function () {
      const { totalVideoFrames, creationTime } = real.call(this);
      return { totalVideoFrames, creationTime, droppedVideoFrames: Math.floor(totalVideoFrames / 3) } as never;
    };
  });
  const { id } = await asha.makeRoom();
  await Promise.all([asha, ravi].map((who) => who.open(`/r/${id}`)));
  await putOn(asha, world.films.add('Harbour.mp4', makeFilm('one minute').file));
  await runsPast(1, page, ravi.page);
  const stops = ravi.page.evaluate(
    () =>
      new Promise((done) => {
        const video = document.querySelector('[data-film] video');
        video?.addEventListener('pause', () => done('stopped'), { once: true });
        window.addEventListener('film-went-over', () => done('went on'), { once: true });
      }),
  );

  // Until the app's player is in step it lies unseen under a page that still draws the film.
  await expect.poll(() => phone.asked('player.open'), { timeout: 30_000 }).toBeDefined();
  await expect(page.locator('html[data-under]')).toHaveCount(1);
  await expect.poll(() => plays(page)).toBe(false);
  expect(await phone.asked('player.sound')).toMatchObject({ muted: false });
  const unseen = await page.evaluate(() => {
    const sounds = window.asked.filter((one) => one.call === 'player.sound');
    return sounds.slice(0, -1).every((one) => one.args.muted);
  });
  expect(unseen).toBe(true);
  await ravi.page.evaluate(() => window.dispatchEvent(new Event('film-went-over')));
  expect(await stops).toBe('went on');

  // The next film starts there.
  const first = await phone.asked('player.open');
  await putOn(asha, world.films.add('Lantern.mp4', makeFilm('one minute').file));
  await expect.poll(async () => (await phone.asked('player.open'))?.url).not.toBe(first?.url);
  await expect(page.locator('html[data-under]')).toHaveCount(1);
  expect(await plays(page)).toBe(false);
});
