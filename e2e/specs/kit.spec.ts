// The kit itself: what the other tests believe has to be true.
import type { Page } from '@playwright/test';
import { makeFilm } from '../kit/film.ts';
import { FAR } from '../kit/line.ts';
import { expect, test } from '../kit/test.ts';
import { gaps, takePictures, watchPictures } from '../measure/instep.ts';

test.skip(({ isMobile }) => isMobile, 'The same on every screen');

const play = (page: Page, film: string, from: number) =>
  page.evaluate(
    async ([address, second]) => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = address;
      document.body.append(video);
      video.currentTime = second;
      await video.play();
    },
    [film, from] as const,
  );

const shownSoFar = (page: Page) => page.evaluate(() => (window as unknown as { shown: unknown[] }).shown.length);

test('the measured gap is the real one', async ({ world, person }) => {
  const film = world.films.add('gap.mp4', makeFilm({ seconds: 60 }).file);
  const [asha, ravi] = await Promise.all([person('asha'), person('ravi')]);
  await Promise.all([asha, ravi].map(({ page }) => page.goto('https://films.test/')));
  await play(asha.page, film, 0);
  await play(ravi.page, film, 0);
  await Promise.all([asha, ravi].map(({ page }) => watchPictures(page)));
  /** How far Ravi is ahead, by half of the moments. */
  const ahead = async () => {
    await Promise.all([asha, ravi].map(({ page }) => takePictures(page)));
    await expect.poll(() => shownSoFar(ravi.page)).toBeGreaterThan(30);
    const [a, b] = await Promise.all([takePictures(asha.page), takePictures(ravi.page)]);
    const sorted = gaps(a, b)
      .map(({ ms }) => ms)
      .sort((x, y) => x - y);
    return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
  };
  const before = await ahead();
  // Ravi goes to 400 ms ahead of where he was; Asha stays.
  const moved = await ravi.page.evaluate(() => {
    const video = document.querySelector('video') as HTMLVideoElement;
    video.playbackRate = 2;
    const from = video.currentTime;
    const at = performance.now();
    return new Promise<number>((done) => {
      const look = () => {
        const ahead = video.currentTime - from - (performance.now() - at) / 1000;
        if (ahead < 0.4) return void requestAnimationFrame(look);
        video.playbackRate = 1;
        done(ahead * 1000);
      };
      look();
    });
  });
  const change = (await ahead()) - before;
  // `currentTime` goes by whole pictures, two at a time at double speed, so `moved` is only right to 67 ms.
  expect(change).toBeGreaterThan(moved - 100);
  expect(change).toBeLessThan(moved + 100);
});

test('a far line is slow, a silent one says nothing, a cut one is noticed', async ({ person }) => {
  const asha = await person('asha');
  const room = await asha.makeRoom();
  await asha.page.goto('https://films.test/');
  await asha.open('/robots.txt');
  asha.line.shape = FAR;
  const trip = await asha.page.evaluate(async (id) => {
    const socket = new WebSocket(`wss://sang.test/ws/rooms/${id}`);
    Object.assign(window, { socket, over: new Promise((done) => socket.addEventListener('close', done)) });
    await new Promise((done) => socket.addEventListener('open', done));
    const at = performance.now();
    socket.send('ping');
    await new Promise((done) => socket.addEventListener('message', done, { once: true }));
    return performance.now() - at;
  }, room.id);
  expect(trip).toBeGreaterThanOrEqual(195);
  expect(trip).toBeLessThan(700);

  asha.line.set('silent');
  const heard = asha.page.evaluate(() => {
    const { socket } = window as unknown as { socket: WebSocket };
    const answer = new Promise((done) => socket.addEventListener('message', () => done('answer'), { once: true }));
    socket.send('ping');
    return Promise.race([answer, new Promise((done) => setTimeout(done, 800, 'silence'))]);
  });
  expect(await heard).toBe('silence');
  asha.line.set('cut');
  await asha.page.evaluate(() => (window as unknown as { over: Promise<unknown> }).over);
});

test('a room can be put to sleep with people in it', async ({ world, person }) => {
  const asha = await person('asha');
  const room = await asha.makeRoom();
  await asha.open('/robots.txt');
  const hello = await asha.page.evaluate(async (id) => {
    const socket = new WebSocket(`wss://sang.test/ws/rooms/${id}`);
    const heard: string[] = [];
    Object.assign(window, { socket, heard });
    socket.addEventListener('message', ({ data }) => heard.push(data));
    await new Promise((done) => socket.addEventListener('open', done));
    const first = new Promise((done) => socket.addEventListener('message', done, { once: true }));
    socket.send(JSON.stringify({ t: 'hello' }));
    await first;
    return heard[0];
  }, room.id);
  expect(hello).toContain('welcome');
  await world.beta.sleep(room.id);
  const after = await asha.page.evaluate(async () => {
    const { socket } = window as unknown as { socket: WebSocket };
    const next = new Promise<string>((done) =>
      socket.addEventListener('message', ({ data }) => done(data), { once: true }),
    );
    socket.send(JSON.stringify({ t: 'room.companion', on: true }));
    return next;
  });
  expect(after).toContain('"companion":true');
});

test('nobody asks for an address the tests don’t know', async ({ world, person }) => {
  const asha = await person('asha');
  await asha.page.goto('https://films.test/');
  await asha.page.evaluate(() => fetch('https://nobody.test/').catch(() => {}));
  expect([...world.internet.strangers]).toEqual(['nobody.test']);
  world.internet.strangers.clear();
});
