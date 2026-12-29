import { expect, test, type Browser } from '@playwright/test';
import { apart, join as joinRoom, places, put, running } from './devices';
import { startRoom, type Room } from './room';

let room: Room;
test.beforeEach(async () => { room = await startRoom(); });
test.afterEach(async () => { await room.stop(); });
const join = (browser: Browser, who: string, touch?: boolean) => joinRoom(room, browser, who, touch);

test('two devices play as one', async ({ browser }) => {
  const [a, b] = await Promise.all([join(browser, 'Asha'), join(browser, 'Ravi')]);
  room.trouble('Ravi', { lag: 80 });
  await put(a, 'one.mp4');
  await running(a);
  await running(b);
  await a.waitForTimeout(8_000);
  const steady = await apart(a, b);
  await a.evaluate(() => window.player.do({ do: 'seek', to: 60 }));
  await a.waitForTimeout(6_000);
  const jumped = await apart(a, b);
  console.log({ steady, jumped });
  expect(steady).toBeLessThan(50);
  expect(jumped).toBeLessThan(50);
  expect((await places(a))[0]).toBeGreaterThan(62);
  await b.evaluate(() => window.player.do({ do: 'toggle' }));
  await expect.poll(() => a.evaluate(() => window.player.video.paused)).toBe(true);
  await a.waitForTimeout(500);
  const [x, y] = await places(a, b);
  expect(Math.abs(x! - y!)).toBeLessThan(0.1);
});

test('someone who comes later is with the others soon', async ({ browser }) => {
  const a = await join(browser, 'Asha');
  await put(a, 'one.mp4', 20);
  await running(a);
  await a.waitForTimeout(3_000);
  const b = await join(browser, 'Ravi');
  const from = Date.now();
  await expect.poll(() => apart(a, b), { timeout: 15_000 }).toBeLessThan(80);
  console.log({ joinedMs: Date.now() - from });
});

test('a device whose film stops coming is waited for, and says so', async ({ browser }) => {
  const [a, b] = await Promise.all([join(browser, 'Asha'), join(browser, 'Ravi')]);
  room.trouble('Ravi', { slow: 300 });
  await put(a, 'one.mp4');
  await running(b);
  room.trouble('Ravi', { silent: true });
  await a.evaluate(() => window.player.do({ do: 'seek', to: 90 }));
  await expect.poll(() => room.view().waiting.map((w) => w.name)).toEqual(['Ravi']);
  expect(await a.evaluate(() => window.player.video.paused)).toBe(true);
  room.trouble('Ravi', {});
  // The silent connection is given up and opened again by itself, or the room goes on without.
  await expect.poll(() => room.view().running, { timeout: 25_000 }).toBe(true);
  await expect.poll(() => apart(a, b), { timeout: 25_000 }).toBeLessThan(80);
});

test('cut off for a while, the film plays on, and is in step again after', async ({ browser }) => {
  const [a, b] = await Promise.all([join(browser, 'Asha'), join(browser, 'Ravi')]);
  await put(a, 'one.mp4');
  await running(b);
  await b.waitForTimeout(3_000);
  await b.evaluate(() => window.net(false));
  await b.waitForTimeout(4_000);
  expect(await b.evaluate(() => window.player.video.paused)).toBe(false);
  await b.evaluate(() => window.net(true));
  await expect.poll(() => apart(a, b), { timeout: 10_000 }).toBeLessThan(80);
});

test('a page nobody touched plays without sound, and a tap brings it', async ({ browser }) => {
  const a = await join(browser, 'Asha');
  await put(a, 'one.mp4');
  await running(a);
  const b = await join(browser, 'Ravi', false);
  await expect.poll(() => b.evaluate(() => [window.player.video.paused, window.player.video.muted, window.player.movie.get().tap]), { timeout: 10_000 }).toEqual([false, true, 'sound']);
  await b.mouse.click(300, 200);
  await expect.poll(() => b.evaluate(() => [window.player.video.muted, window.player.movie.get().tap])).toEqual([false, null]);
});

test('the queue goes on by itself, and a film ends for all', async ({ browser }) => {
  const [a, b] = await Promise.all([join(browser, 'Asha'), join(browser, 'Ravi')]);
  await put(a, 'two.mp4', 6);
  await b.evaluate(() => { window.player.ask({ do: 'add', items: [{ key: 'url:one.mp4', title: 'One' }] }); });
  await running(a);
  await expect.poll(() => a.evaluate(() => window.player.room.get().film?.key), { timeout: 15_000 }).toBe('url:one.mp4');
  await running(b);
});

test('a stream plays, and what can’t play says why and stops nobody', async ({ browser }) => {
  const [a, b] = await Promise.all([join(browser, 'Asha'), join(browser, 'Ravi')]);
  await put(a, 'stream.m3u8', 10);
  await running(a);
  await a.waitForTimeout(6_000);
  expect(await apart(a, b)).toBeLessThan(80);
  await put(a, 'broken.mp4');
  await expect.poll(() => a.evaluate(() => window.player.movie.get().failed?.why), { timeout: 15_000 }).toBe('format');
  await put(a, 'nothing-there.mp4');
  await expect.poll(() => a.evaluate(() => window.player.movie.get().failed?.why), { timeout: 15_000 }).toBe('gone');
  room.trouble('Ravi', { status: 403 });
  await put(a, 'one.mp4');
  await running(a);
  expect(room.view().running).toBe(true);
  expect(room.view().unable.map((u) => u.name)).toEqual(['Ravi']);
});
