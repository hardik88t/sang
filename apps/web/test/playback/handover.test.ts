// A phone whose browser drops a film's pictures: the film goes over to the app's own player while it plays, and the
// room must not notice.
import { ALONE, VIDEO } from '@sang/sync';
import { apart, Device, type FakePlayer, House, must, NEAR, World, worst } from '@sang/sync/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHandover } from '../../src/features/playback/player/handover.ts';
import { type Suited, type SuitTools, suit } from '../../src/features/playback/player/inside/suit.ts';
import { createPhoneScreen, type PhoneScreen } from '../../src/features/playback/player/phone.ts';
import type { Opened, Screen } from '../../src/features/playback/player/types.ts';
import { App, BRIDGE_MS, LOOK } from './app.ts';

const FILM: Opened = { key: 'yt:film', title: 'Night', kind: 'file', url: '/film/night.mp4' };
const settled = () => new Promise((done) => setTimeout(done));

beforeEach(() => vi.stubGlobal('location', { href: 'https://sang.test/r/night' }));
afterEach(() => vi.unstubAllGlobals());

/** Asha's browser and Ravi's phone are two minutes into a film. Ravi's page has it so far. */
async function room({
  how = { app: LOOK } as Partial<Suited>,
  app: isApp = true,
  kept: was = '',
  hangs = 0,
  limits = VIDEO,
} = {}) {
  const world = new World();
  const app = new App(world);
  const house = new House(world);
  const [asha, ravi] = [new Device(house, 'Asha', NEAR), new Device(house, 'Ravi', NEAR)];
  for (const one of [asha, ravi]) one.come();
  world.run(1_000);
  asha.put();
  world.run(120_000);
  const page = ravi.film;
  const kept = new Map<string, string | null>(was ? [['pictures', was]] : []);
  let onPage = true;
  const screen: PhoneScreen = createPhoneScreen(app, {
    hooks: {
      changed: () => {
        ravi.engine.look();
        handover.look();
      },
      failed: () => handover.broke(),
      outside() {},
      limits,
    },
    words() {},
    seen: (is) => app.asked.push(`seen ${is}`),
    timers: world.timers,
    wall: () => world.now,
  });
  const handover = createHandover({
    client: ravi.client,
    timers: world.timers,
    ahead: () => 0,
    keep: { get: (name) => kept.get(name) ?? null, set: (name, value) => kept.set(name, value) },
    page: page as unknown as Screen,
    phone: () => screen,
    ask: isApp ? async () => ({ feed: null, sound: null, mute: null, ...how }) : null,
  });
  // The page looks four times a second.
  const look = () => {
    handover.look();
    world.in(250, look);
  };
  look();
  const start = async (film = FILM) => {
    const began = handover.start(film, must(ravi.client.view()).turn, () => {
      onPage = false;
      ravi.player = Object.defineProperty(screen, 'time', {
        get: () => app.film?.time ?? 0,
      }) as unknown as FakePlayer;
      const use = () => ravi.engine.use(screen, must(ravi.client.view()).turn, true);
      if (!hangs) return use();
      app.film?.stall(hangs, true);
      world.in(hangs, () => {
        app.say();
        world.in(BRIDGE_MS, use);
      });
    });
    await settled();
    return began;
  };
  /** Whether the room stood still for a moment. */
  const waits = (ms: number) => {
    let stood = false;
    for (let t = 0; t < ms; t += 50) {
      world.run(50);
      stood ||= !house.view().running;
    }
    return stood;
  };
  return { world, app, house, asha, ravi, page, kept, handover, start, waits, onPage: () => onPage };
}

it('goes over in the middle of the film: nobody waits, nothing jumps, and it stays in step', async () => {
  const { world, app, asha, ravi, page, handover, start, waits, onPage } = await room();
  expect(handover.costly.get()).toBe(false);
  expect(await start()).toBe(true);
  expect(waits(5_000)).toBe(false);
  expect(onPage()).toBe(false);
  expect(apart(asha, ravi)).toBeLessThan(0.05);
  expect(waits(10_000)).toBe(false);
  expect(worst(world, 20_000, asha, ravi)).toBeLessThan(0.05);
  expect([page.jumps, page.stops]).toEqual([0, 0]);
  // Until it took over nobody saw it or heard it.
  const seen = app.asked.indexOf('seen yes');
  expect(app.asked.indexOf('seen ready')).toBeLessThan(seen);
  expect(app.asked.slice(0, seen).filter((one) => /"muted":false/.test(one))).toEqual([]);
  expect(app.asked.slice(seen).filter((one) => /^sound/.test(one))).toEqual(['sound {"volume":1,"muted":false}']);
  // And the next film starts there.
  expect(handover.costly.get()).toBe(true);
});

it.each([[300], [350], [400], [450], [500], [1000, 0, 500]])(
  'takes over only once it is surely in step: a phone’s sound can start %i ms after a jump, or later one time than the next',
  async (...late) => {
    const { world, app, asha, ravi, start, waits, onPage } = await room();
    app.late = late;
    await start();
    let ms = 0;
    while (onPage() && ms < 30_000) {
      expect(waits(50)).toBe(false);
      ms += 50;
    }
    expect(onPage()).toBe(false);
    expect(apart(asha, ravi)).toBeLessThan(0.05);
    expect(worst(world, 10_000, asha, ravi)).toBeLessThan(0.05);
  },
);

it('goes over on a busy phone too, whose place wavers', async () => {
  const { app, asha, ravi, start, waits, onPage } = await room();
  app.wavers = 0.1;
  await start();
  expect(waits(15_000)).toBe(false);
  expect(onPage()).toBe(false);
  expect(apart(asha, ravi)).toBeLessThan(0.1);
});

it('catches up without a jump when the phone hangs for a moment just then', async () => {
  const { world, app, asha, ravi, start, waits, onPage } = await room({ hangs: 100 });
  await start();
  while (onPage()) expect(waits(50)).toBe(false);
  const seen = app.asked.length;
  expect(waits(5_000)).toBe(false);
  expect(app.asked.slice(seen).filter((one) => one.startsWith('seek'))).toEqual([]);
  expect(worst(world, 10_000, asha, ravi)).toBeLessThan(0.05);
});

it('goes along with whatever the room does meanwhile', async () => {
  const { world, asha, ravi, start, onPage } = await room();
  await start();
  world.run(200);
  asha.client.press({ do: 'seek', to: 1_200 });
  world.run(300);
  asha.client.press({ do: 'pause' });
  world.run(5_000);
  expect(onPage()).toBe(false);
  expect(apart(asha, ravi)).toBeLessThan(0.09);
  asha.client.press({ do: 'play' });
  world.run(5_000);
  expect(worst(world, 5_000, asha, ravi)).toBeLessThan(0.05);
});

it('goes over while the film stands still too, however far off it was then. Alone, a pause is looser', async () => {
  const { world, app, asha, ravi, start, onPage } = await room({ limits: ALONE });
  app.late = [1_500, 800];
  await start();
  world.run(3_000);
  expect(onPage()).toBe(true);
  asha.client.press({ do: 'pause' });
  world.run(5_000);
  expect(onPage()).toBe(false);
  expect(apart(asha, ravi)).toBeLessThan(0.05);
});

it('stays in the page when the app’s player can’t have it, gives up, or never gets in step', async () => {
  const cannot = await room({ how: {} });
  await cannot.start();
  cannot.world.run(1_000);
  expect(cannot.app.asked.filter((one) => /^(open|seen)/.test(one))).toEqual([]);

  const breaks = await room();
  await breaks.start();
  breaks.world.run(100);
  breaks.app.say({ state: 'failed', why: 'unsupported' });
  breaks.world.run(100);
  await settled();
  expect(breaks.app.asked.slice(-2)).toEqual(['close', 'seen no']);

  const slow = await room();
  slow.app.stuck = true;
  await slow.start();
  slow.world.run(29_000);
  expect(slow.app.asked).not.toContain('close');
  slow.world.run(2_000);
  expect(slow.app.asked.slice(-2)).toEqual(['close', 'seen no']);

  // Who can't have it or broke isn't asked again.
  for (const { start } of [cannot, breaks]) expect(await start()).toBe(false);

  for (const { world, asha, ravi, onPage, kept } of [cannot, breaks, slow]) {
    expect(onPage()).toBe(true);
    expect(kept.size).toBe(0);
    expect(worst(world, 5_000, asha, ravi)).toBeLessThan(0.05);
  }
});

it('tries again when only the time ran out, three times with one film', async () => {
  const { app, world, start, waits, onPage } = await room();
  const outOfTime = async (film?: Opened) => {
    app.stuck = true;
    expect(await start(film)).toBe(true);
    expect(waits(15_000)).toBe(false);
    expect(await start(film)).toBe(false); // it's at it
    expect(waits(16_000)).toBe(false);
    expect(app.asked.slice(-2)).toEqual(['close', 'seen no']);
  };
  for (let n = 0; n < 3; n++) await outOfTime();
  app.stuck = false;
  expect(await start()).toBe(false);
  world.run(5_000);
  expect(onPage()).toBe(true);

  const next = { ...FILM };
  for (let n = 0; n < 2; n++) await outOfTime(next);
  app.stuck = false;
  expect(await start(next)).toBe(true);
  expect(waits(5_000)).toBe(false);
  expect(onPage()).toBe(false);
});

it('is let go with the film, also while the app is still being asked', async () => {
  const { app, world, handover, start, onPage } = await room();
  const asked = start();
  handover.stop();
  await asked;
  world.run(5_000);
  expect(app.asked.filter((one) => /^(open|seen)/.test(one))).toEqual([]);
  expect(onPage()).toBe(true);
});

it('waits for a line that has room for the film twice, and leaves a browser and a file of one’s own alone', async () => {
  const { start, page } = await room();
  expect(await start({ ...FILM, file: new Blob() })).toBe(false);
  page.stall(1_000);
  expect(await start()).toBe(false);
  const browser = await room({ app: false, kept: 'app' });
  expect(await browser.start()).toBe(false);
  expect(browser.handover.costly.get()).toBe(false);
});

it('from then on the app has every film it can show, and the page the others', async () => {
  expect((await room({ kept: 'app' })).handover.costly.get()).toBe(true);
  const how = (look: typeof LOOK) => {
    const tools: SuitTools = {
      language: null,
      weak: true,
      askApp: async () => look,
      tools: {} as never,
      can: {} as never,
    };
    return suit(FILM, tools);
  };
  expect((await how(LOOK)).app).toBe(LOOK);
  expect(await how({ ...LOOK, picture: undefined })).toEqual({ feed: null, sound: null, mute: null, unread: true });
});
