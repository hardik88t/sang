// The call in real Chromium pages, over real connections on this computer, with a
// made-up mic and camera. Run with `pnpm --filter @sang/call test:browser`.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRoom } from './room.ts';
import { speech } from './speech.ts';
import { startWire } from './wire.ts';

let vite: ViteDevServer;
let browser: Browser;
let base = '';
const temp = mkdtempSync(path(tmpdir(), 'sang-call-'));

beforeAll(async () => {
  vite = await createServer({
    root: import.meta.dirname,
    configFile: false,
    logLevel: 'error',
    server: { port: 0, host: '127.0.0.1', fs: { strict: false } },
  });
  await vite.listen();
  base = vite.resolvedUrls?.local[0] ?? '';
  writeFileSync(path(temp, 'speech.wav'), speech(5));
  browser = await chromium.launch({
    executablePath: process.env.SANG_CHROMIUM || undefined,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      // Real addresses, so that wire.ts can stand in for them.
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      `--use-file-for-fake-audio-capture=${path(temp, 'speech.wav')}`,
    ],
  });
  // The first page has every file made ready, so the tests don't wait for it.
  await inRoom(async (_room, person) => {
    await person('First');
  });
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await vite?.close();
  rmSync(temp, { recursive: true, force: true });
});

/** A room and its people, checked and closed at the end of the test. */
async function inRoom(
  test: (room: ReturnType<typeof startRoom>, person: (name: string, extra?: string) => Promise<Page>) => Promise<void>,
  wire?: ReturnType<typeof startWire>,
) {
  const room = startRoom(wire?.pass);
  const context = await browser.newContext();
  const errors: string[] = [];
  try {
    await test(room, async (name, extra = '') => {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(`${base}?name=${name}&ws=${room.port}${extra}`);
      await page.waitForFunction(() => globalThis.t);
      return page;
    });
    expect(errors).toEqual([]);
    expect(room.lines.filter((l) => l.startsWith('REFUSED'))).toEqual([]);
  } finally {
    await context.close();
    room.stop();
    await wire?.stop();
  }
}

// From a click, as in the app: that's also what lets the page play sound.
const join = async (page: Page, mic = true, cam = false) => {
  await page.evaluate(
    ({ mic, cam }) => {
      document.onclick = () => {
        document.onclick = null;
        void t.call.join({ mic, cam });
      };
    },
    { mic, cam },
  );
  await page.mouse.click(10, 10);
};
const until = (page: Page, test: () => unknown, timeout = 15_000) =>
  page.waitForFunction(test, undefined, { timeout, polling: 30 });
const connected = (page: Page, n = 1) =>
  page.waitForFunction((want) => t.others().length === want && t.others().every((o) => o.link === 'on'), n, {
    timeout: 20_000,
    polling: 30,
  });
const stats = (page: Page) => page.evaluate(() => t.stats());
const wait = (ms: number) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const heard = async (page: Page, ms: number) => {
  const before = await stats(page);
  await wait(ms);
  const after = await stats(page);
  return { audio: after.audioIn - before.audioIn, video: after.videoIn - before.videoIn };
};
const speaks = (page: Page) => until(page, () => t.speaking().length === 1);

describe.concurrent('a call', () => {
  it('two people hear and see each other, each packet of voice sent twice', () =>
    inRoom(async (room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await join(a, true, true);
      await until(a, () => t.self().inCall);
      await join(b);
      await Promise.all([connected(a), connected(b)]);
      await Promise.all([speaks(a), speaks(b)]);
      await until(b, () => t.others()[0]?.video?.getVideoTracks()[0]?.muted === false);
      expect((await heard(b, 700)).video).toBeGreaterThan(3);
      expect((await stats(a)).videoIn).toBe(0);
      expect(await a.evaluate(() => t.voice())).toBe('red');
      expect(await b.evaluate(() => t.voice())).toBe('red');
      expect(await b.evaluate(() => t.call.blocked.get())).toBe(false);
      expect(room.lines).toEqual(['Asha started a video call', 'Ben joined the call']);
    }));

  it('pictures come in the kind that costs a device less, and in the usual one again', () =>
    inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a, true, true), join(b)]);
      await Promise.all([connected(a), connected(b)]);
      await until(b, () => t.others()[0]?.video?.getVideoTracks()[0]?.muted === false);
      expect(await a.evaluate(() => t.kinds())).toEqual(['video/VP8']);
      await b.evaluate(() => t.call.costly(true));
      await until(a, async () => (await t.kinds()).join() === 'video/VP9');
      expect((await heard(b, 1_000)).video).toBeGreaterThan(3);
      // Also over a new connection.
      await b.evaluate(() => t.breakOne());
      await until(a, () => t.made() === 2);
      await until(a, async () => (await t.kinds()).join() === 'video/VP9');
      await b.evaluate(() => t.call.costly(false));
      await until(a, async () => (await t.kinds()).join() === 'video/VP8');
      expect((await heard(b, 1_000)).video).toBeGreaterThan(3);
    }));

  it('a lost room connection is not heard', () =>
    inRoom(async (room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a), join(b)]);
      await Promise.all([connected(a), connected(b)]);
      await a.evaluate(() => t.cut());
      await until(b, () => t.others()[0]?.away);
      expect((await heard(b, 3_000)).audio).toBeGreaterThan(80);
      // What happened meanwhile is made good: they were muted, and turned their camera on.
      await b.evaluate(() => t.call.turnOff(t.others()[0]?.id ?? '', 'mic'));
      await a.evaluate(() => t.call.toggle('cam'));
      await a.evaluate(() => t.back());
      await until(b, () => {
        const o = t.others()[0];
        return o && !o.away && o.cam && !o.mic && o.micOffBy === 'Ben';
      });
      await until(a, () => !t.self().mic && t.self().micOffBy === 'Ben');
      expect(await a.evaluate(() => t.log)).toEqual(['mic off by Ben']);
      expect(await Promise.all([a, b].map((p) => p.evaluate(() => t.made())))).toEqual([1, 1]);
      expect(room.lines.slice(2)).toEqual(['Ben muted Asha']);
    }));

  it('mic and camera go on and off on the same connection', () =>
    inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a, false), join(b, false)]);
      await Promise.all([connected(a), connected(b)]);
      expect((await heard(b, 300)).audio).toBe(0);
      await a.evaluate(() => t.call.toggle('mic'));
      await wait(1500);
      await speaks(b);
      await a.evaluate(() => t.call.toggle('cam'));
      await until(b, () => t.others()[0]?.cam && t.others()[0]?.video?.getVideoTracks()[0]?.muted === false);
      await a.evaluate(async () => {
        await t.call.toggle('cam');
        await t.call.toggle('mic');
      });
      await until(b, () => !t.others()[0]?.cam && !t.others()[0]?.mic && !t.speaking().length);
      expect(await a.evaluate(() => t.self().video)).toBe(null);
      // Hold to talk, let go before the mic is even open, then hold properly.
      await a.evaluate(() => {
        void t.call.talk(true);
        void t.call.talk(false);
      });
      await until(a, () => !t.self().busy && !t.self().talking && !t.self().mic);
      await a.evaluate(() => t.call.talk(true));
      await speaks(b);
      await a.evaluate(() => t.call.talk(false));
      await until(b, () => !t.others()[0]?.mic);
      expect(await b.evaluate(() => t.made())).toBe(1);
    }));

  it.each(['clear', 'standard', 'original'])(
    'a mic with %s sound goes off and on without opening again, and sends nothing while it is off',
    (noise) =>
      inRoom(async (_room, person) => {
        const [a, b] = await Promise.all([person('Asha', `&noise=${noise}`), person('Ben')]);
        await Promise.all([join(a), join(b, false), connected(a), connected(b)]);
        await speaks(b);
        for (const _ of [1, 2]) {
          await a.evaluate(() => t.call.toggle('mic'));
          await until(b, () => !t.others()[0]?.mic && !t.speaking().length);
          const [sent, loudest] = await Promise.all([heard(b, 1_000), b.evaluate(() => t.loudest())]);
          expect([sent.audio, loudest < 0.01]).toEqual([0, true]); // Ben's browser makes a faint hiss by itself
          await a.evaluate(() => t.call.toggle('mic'));
          await speaks(b);
        }
        expect(await a.evaluate(() => t.mics())).toEqual([1, 1]);
        await a.evaluate(() => t.call.leave());
        await until(a, () => !t.mics()[1]);
      }),
  );

  it('four people, one leaving and coming back', () =>
    inRoom(async (room, person) => {
      const all = await Promise.all(['Asha', 'Ben', 'Cy', 'Dee'].map((n) => person(n)));
      for (const p of all) {
        await join(p, true, true);
        await until(p, () => t.self().inCall);
      }
      await Promise.all(all.map((p) => connected(p, 3)));
      const fifth = await person('Eli');
      await join(fifth);
      await until(fifth, () => t.self().error === 'Call is full (4 max)' && !t.self().busy);
      const [first, b] = all as [Page, Page];
      await b.evaluate(() => t.call.leave());
      await Promise.all(all.filter((p) => p !== b).map((p) => connected(p, 2)));
      await join(b);
      await Promise.all(all.map((p) => connected(p, 3)));
      // The same order for everyone: as they joined.
      const seats = room.seats().map((s) => s.id);
      const orders = await Promise.all(all.map((p) => p.evaluate(() => t.others().map((o) => o.id))));
      for (const order of orders) expect(order).toEqual(seats.filter((id) => order.includes(id)));
      expect(await first.evaluate(() => t.open())).toBe(3);
      expect(room.lines.slice(-2)).toEqual(['Ben left the call', 'Ben joined the call']);
    }));

  it('the server starts again: everyone sits down again by themselves', () =>
    inRoom(async (room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a), join(b)]);
      await Promise.all([connected(a), connected(b)]);
      room.restart();
      await until(a, () => t.made() === 2 || t.others()[0]?.link !== 'on');
      await Promise.all([connected(a), connected(b)]);
      await speaks(a);
      expect(room.seats()).toHaveLength(2);
    }));

  it('a connection that breaks on one side is made again', () =>
    inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a), join(b)]);
      await Promise.all([connected(a), connected(b)]);
      await b.evaluate(() => t.breakOne());
      await until(a, () => t.others()[0]?.link !== 'on');
      await Promise.all([connected(a), connected(b)]);
      await speaks(a);
    }));

  it('a route that is cut for a while carries sound again soon after', () => {
    const wire = startWire();
    return inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a), join(b)]);
      await Promise.all([connected(a), connected(b)]);
      await speaks(b);
      wire.loss = 1;
      await wait(200);
      expect((await heard(b, 500)).audio).toBe(0);
      await until(b, () => t.others()[0]?.link !== 'on');
      await until(a, () => t.others()[0]?.link !== 'on');
      wire.loss = 0;
      await Promise.all([connected(a), connected(b)]);
      await Promise.all([speaks(a), speaks(b)]);
      expect(await b.evaluate(() => t.made())).toBe(1);
    }, wire);
  });

  it('with no way between the two devices the voices go through the room, until there is one', () => {
    const wire = startWire();
    wire.loss = 1;
    return inRoom(async (room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a, true, true), join(b)]);
      await Promise.all([a, b].map((p) => until(p, () => t.others()[0]?.link === 'room')));
      await Promise.all([speaks(a), speaks(b)]);
      expect(await b.evaluate(() => t.loudest())).toBeGreaterThan(0.05);
      expect(await b.evaluate(() => t.others()[0])).toMatchObject({ cam: true, video: null });
      // Nothing is sent for a mic that's off.
      await Promise.all([a, b].map((p) => p.evaluate(() => t.call.toggle('mic'))));
      await Promise.all([a, b].map((p) => until(p, () => !t.others()[0]?.mic && !t.speaking().length)));
      const muted = room.pieces();
      await wait(500);
      expect(room.pieces()).toBe(muted);
      await Promise.all([a, b].map((p) => p.evaluate(() => t.call.toggle('mic'))));
      await Promise.all([speaks(a), speaks(b)]);
      wire.loss = 0;
      await Promise.all([connected(a), connected(b)]);
      await expect.poll(() => room.seats().some((s) => s.through)).toBe(false);
      await wait(200);
      const direct = room.pieces();
      await Promise.all([speaks(a), speaks(b)]);
      expect(await b.evaluate(() => t.loudest())).toBeGreaterThan(0.05);
      expect(room.pieces()).toBe(direct);
    }, wire);
  });

  it('with a tenth of the packets lost, hardly any voice is', () => {
    const wire = startWire();
    return inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha', '&noise=original'), person('Ben')]);
      await Promise.all([join(a), join(b, false)]);
      await Promise.all([connected(a), connected(b)]);
      await speaks(b);
      const before = await stats(b);
      wire.loss = 0.1;
      await wait(5_000);
      const after = await stats(b);
      // About 1% here, and 9% when voice is sent once.
      expect((after.madeUp - before.madeUp) / (after.samples - before.samples)).toBeLessThan(0.05);
    }, wire);
  });

  it('setup messages lost on the way are made good', () =>
    inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await join(a);
      await until(a, () => t.self().inCall);
      // Ben's page is gone from the room the moment he sits down.
      await b.evaluate(() => {
        t.call.self.subscribe(() => {
          if (t.self().inCall && !t.log.length) {
            t.log.push('cut');
            t.cut();
          }
        });
      });
      await join(b);
      await until(b, () => t.log.length);
      await wait(500);
      await b.evaluate(() => t.back());
      await Promise.all([connected(a), connected(b)]);
      await speaks(b);
    }));

  it('nobody sends pictures to a page off the screen, and fewer to a busy one', () =>
    inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha'), person('Ben')]);
      await Promise.all([join(a, true, true), join(b)]);
      await Promise.all([connected(a), connected(b)]);
      await until(b, () => t.others()[0]?.video?.getVideoTracks()[0]?.muted === false);
      await b.evaluate(() => t.call.shown(false));
      await wait(500);
      const away = await heard(b, 1_000);
      expect(away.video).toBe(0);
      expect(away.audio).toBeGreaterThan(5);
      await b.evaluate(() => t.call.shown(true));
      await wait(500);
      expect((await heard(b, 1_000)).video).toBeGreaterThan(5);
      await b.evaluate(() => {
        t.call.ease();
        t.call.ease();
      });
      await wait(500);
      const eased = (await heard(b, 2_000)).video;
      expect(eased).toBeGreaterThan(1);
      expect(eased).toBeLessThan(10);
    }));

  it.each(['clear', 'standard', 'original'])('voice gets through with %s sound, and after changing it', (noise) =>
    inRoom(async (_room, person) => {
      const [a, b] = await Promise.all([person('Asha', `&noise=${noise}`), person('Ben')]);
      await Promise.all([join(a), join(b, false)]);
      await Promise.all([connected(a), connected(b)]);
      await speaks(b);
      await a.evaluate((next) => t.setSound({ noise: next as 'clear' }), noise === 'clear' ? 'original' : 'clear');
      await wait(2_000); // long enough for noise cancelling to have made up its mind
      expect(await a.evaluate(() => t.self())).toMatchObject({ mic: true, busy: false, error: '' });
      await speaks(b);
      expect(await b.evaluate(() => t.made())).toBe(1);
    }),
  );

  it('calls turned off in the room end it for everyone', () =>
    inRoom(async (room, person) => {
      const a = await person('Asha');
      await join(a);
      await until(a, () => t.self().inCall && !t.self().busy);
      room.rules({ calls: false });
      await until(a, () => !t.self().inCall && !t.self().mic);
      await join(a);
      await until(a, () => t.self().error === 'Calls are off in this room');
      expect(room.seats()).toEqual([]);
    }));
});
