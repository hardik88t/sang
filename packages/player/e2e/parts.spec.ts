import { expect, test, type Browser } from '@playwright/test';
import { join as joinRoom, put, running } from './devices';
import { startRoom, type Room } from './room';

let room: Room;
test.beforeEach(async () => { room = await startRoom(); });
test.afterEach(async () => { await room.stop(); });
const join = (browser: Browser, who: string, touch?: boolean) => joinRoom(room, browser, who, touch);

test('a film from one device reaches the other, follows the room, and comes back after a cut', async ({ browser }) => {
  const [a, b] = await Promise.all([join(browser, 'Asha'), join(browser, 'Ravi')]);
  await a.evaluate(async () => {
    const blob = await (await fetch('/film/one.mp4?who=file')).blob();
    window.player.share(new File([blob], 'Holiday film.mp4', { type: 'video/mp4' }));
  });
  await running(a);
  await expect.poll(() => b.evaluate(() => ({ width: window.player.video.videoWidth, paused: window.player.video.paused, title: window.player.movie.get().film?.title })), { timeout: 15_000 })
    .toMatchObject({ width: expect.any(Number), paused: false, title: 'Holiday film' });
  await expect.poll(() => b.evaluate(() => window.player.video.videoWidth)).toBeGreaterThan(100);       // smaller while the network finds its feet
  expect(await a.evaluate(() => window.player.movie.get().sharing)).toBe(1);
  expect(room.view().unable).toEqual([]);
  await b.evaluate(() => window.player.do({ do: 'pause' }));
  await expect.poll(() => a.evaluate(() => window.player.video.paused)).toBe(true);
  await b.evaluate(() => window.player.do({ do: 'play' }));
  await running(a);
  // Ravi's page is loaded again: he asks for the film, and gets it.
  await b.reload();
  await expect.poll(() => b.evaluate(() => window.player?.video.videoWidth ?? 0), { timeout: 15_000 }).toBeGreaterThan(100);
  await a.evaluate(() => { window.player.ask({ do: 'unshare' }); });
  await expect.poll(() => b.evaluate(() => window.player.movie.get().stage)).toBe('none');
});

test('another sound track plays in step with the picture', async ({ browser }) => {
  const a = await join(browser, 'Asha');
  await put(a, 'sounds.mp4');
  await running(a);
  await a.evaluate(() => window.player.sounds.look());
  const list = await a.evaluate(() => window.player.sounds.state.get());
  expect(list).toMatchObject({ usual: 'Hindi', list: [{ label: 'English' }] });
  await a.evaluate(() => window.player.sounds.pick(window.player.sounds.state.get().list[0]!.id));
  const sound = () => a.evaluate(() => {
    const alt = window.player.box.querySelector('audio')!;
    const v = window.player.video;
    return { quiet: v.muted, plays: !alt.paused && alt.readyState > 2, off: Math.abs(alt.currentTime - v.currentTime) };
  });
  await expect.poll(async () => { const s = await sound(); return s.quiet && s.plays && s.off < 0.06; }, { timeout: 15_000 }).toBe(true);
  await a.evaluate(() => window.player.do({ do: 'seek', to: 40 }));
  await a.waitForTimeout(3_000);
  await expect.poll(async () => { const s = await sound(); return s.quiet && s.plays && s.off < 0.06; }, { timeout: 15_000 }).toBe(true);
  await a.evaluate(() => window.player.do({ do: 'pause' }));
  await expect.poll(() => a.evaluate(() => window.player.box.querySelector('audio')!.paused)).toBe(true);
  await a.evaluate(() => { window.player.sounds.pick(null); });
  await expect.poll(() => a.evaluate(() => window.player.video.muted)).toBe(false);
});

test('captions from this device show at their moment', async ({ browser }) => {
  const a = await join(browser, 'Asha');
  await put(a, 'one.mp4');
  await running(a);
  await a.evaluate(() => window.player.captions.addOwn('mine.srt', new TextEncoder().encode('1\n00:00:20,000 --> 00:00:22,000\nHello <i>there</i>\n')));
  await a.evaluate(() => window.player.do({ do: 'seek', to: 19 }));
  const saw = await a.evaluate(() => new Promise<number>((ok) => {
    const stop = window.player.captions.state.subscribe(() => { if (window.player.captions.state.get().lines[0] === 'Hello there') { stop(); ok(window.player.video.currentTime); } });
  }));
  expect(Math.abs(saw - 20)).toBeLessThan(0.1);
});

test('the place is kept: on a pause, and when the page goes', async ({ browser }) => {
  const a = await join(browser, 'Asha');
  await put(a, 'one.mp4', 30);
  await running(a);
  await a.evaluate(() => window.player.do({ do: 'pause' }));
  await expect.poll(() => a.evaluate(() => window.places.at(-1))).toMatchObject({ key: 'url:one.mp4', leaving: false });
  const places = await a.evaluate(() => window.places);
  expect(places.at(-1)!.pos).toBeGreaterThanOrEqual(30);
  expect(places.length).toBeLessThan(4);
});
