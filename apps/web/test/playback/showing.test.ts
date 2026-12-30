// Which screen a film goes on, and when it's let go. Every screen here only writes down what it's told.
import type { PlayerLook } from '@sang/bridge';
import { createStore } from '@sang/kit';
import type { Film } from '@sang/protocol';
import { type Driver, VIDEO } from '@sang/sync';
import { expect, it, vi } from 'vitest';
import type { Suited } from '../../src/features/playback/player/inside/suit.ts';
import { createShowing, type ShowingParts } from '../../src/features/playback/player/showing.ts';
import { CannotOpen, type Opened, type Screen } from '../../src/features/playback/player/types.ts';
import { Unfetched } from '../../src/ui/index.ts';

const settled = () => new Promise((done) => setTimeout(done));
const AS_IT_IS: Suited = { feed: null, sound: null, mute: null };
const LOOK = { sounds: [], captions: [] } as PlayerLook;

function setup(o: { check?: boolean; suit?: ShowingParts['suit'] } = {}) {
  const did: string[] = [];
  const said: string[] = [];
  const screen = (name: string) => {
    let on = false;
    return {
      limits: VIDEO,
      load() {
        on = true;
        did.push(`${name} loads`);
      },
      clear() {
        if (on) did.push(`${name} off`);
        on = false;
      },
    } as unknown as Screen & { load(film: unknown): void };
  };
  const [video, youtube, phone] = [screen('video'), screen('youtube'), screen('app')];
  const now = { film: { key: 'a', title: 'A' } as Film, turn: 1 };
  const tv = createStore<{ name: string | null }>({ name: null });
  let driver: Driver | null = null;
  let along = false;
  let known = false;
  let take: (() => void) | null = null;
  const open = new Map<string, { signal: AbortSignal; give(film: Opened): void; refuse(error: Error): void }>();
  const parts = {
    client: { view: () => ({ turn: now.turn }), film: () => now.film, position: () => 100, ask() {} },
    engine: {
      use(next: Driver | null, _: number, inStep = false) {
        driver = next;
        along = inStep;
      },
      time: () => 100,
    },
    source: {
      open: (film: Film, { signal }: { signal: AbortSignal }) =>
        new Promise<Opened>((give, refuse) => open.set(film.version ?? film.key, { signal, give, refuse })),
      forTv: async ({ url }: Opened) => ({ url, type: 'video/mp4' }),
    },
    video,
    youtube,
    phone: () => phone,
    handover: {
      costly: { get: () => known },
      start(_: Opened, turn: number, took: (how: Suited, screen: typeof phone) => void) {
        did.push(`asks the app about ${turn}`);
        take = () => took({ ...AS_IT_IS, app: LOOK }, phone);
        return true;
      },
      stop: () => {
        take = null;
      },
    },
    share: { state: createStore({ role: null }), stop() {}, watch() {} },
    tv: {
      device: { state: tv, start() {}, clear() {}, leave: () => tv.set({ name: null }) },
      engine: { on: () => did.at(-1) === 'tv loads', use: () => did.push('tv loads'), stop() {}, time: () => 100 },
    },
    me: () => 'me',
    file: () => null,
    changed() {},
    opened() {},
    suit: o.suit ?? (async () => AS_IT_IS),
    suited: () => did.push('suited'),
    said: (text: string) => said.push(text),
  } as unknown as ShowingParts;
  const showing = createShowing(parts);
  const put = (patch: Partial<Film>, turn = now.turn) => {
    now.film = { ...now.film, ...patch };
    now.turn = turn;
    showing.look();
  };
  return {
    did,
    said,
    showing,
    put,
    driver: () => driver,
    along: () => along,
    /** The app's own player is in step. */
    takes: () => take?.(),
    knows: () => (known = true),
    async opens(name: string, more: Partial<Opened> = {}) {
      const film = { key: 'a', title: 'A', kind: 'file', url: `/${name}`, check: o.check ?? false, ...more } as Opened;
      open.get(name)?.give(film);
      await settled();
    },
    async refuses(name: string) {
      open.get(name)?.refuse(new CannotOpen('server'));
      await settled();
    },
    held: (name: string) => open.get(name)?.signal.aborted === false,
    async toTv(name: string | null) {
      tv.set({ name });
      showing.moved();
      await settled();
    },
    phone,
    video,
  };
}

it('a film the app’s own player has goes there, comes back there from the TV, and is asked about once', async () => {
  let asked = 0;
  const { did, showing, put, opens, toTv, phone, driver } = setup({
    check: true,
    suit: async () => {
      asked += 1;
      return { ...AS_IT_IS, app: LOOK };
    },
  });
  put({});
  await opens('a');
  expect(showing.get()).toMatchObject({ stage: 'on', on: 'app' });
  expect([showing.screen(), driver()]).toEqual([phone, phone]);
  await toTv('Living room');
  expect(showing.get().on).toBe('tv');
  await toTv(null);
  expect(showing.get().on).toBe('app');
  expect(did).toEqual(['app loads', 'suited', 'app off', 'tv loads', 'app loads']);
  expect(asked).toBe(1);
});

it('a film the page had to look into comes back from the TV too', async () => {
  const { showing, put, opens, toTv, video, driver } = setup({ check: true });
  put({});
  await opens('a');
  await toTv('Living room');
  await toTv(null);
  expect(showing.get().on).toBe('video');
  expect(driver()).toBe(video);
});

it('a film that breaks in the page goes to the app, or says why it can’t play', async () => {
  const helped = setup({ suit: async () => ({ ...AS_IT_IS, app: LOOK }) });
  helped.put({});
  await helped.opens('a');
  helped.showing.broke('format');
  await settled();
  expect(helped.did).toEqual(['video loads', 'app loads', 'video off', 'suited']);
  expect(helped.showing.get().on).toBe('app');
  // And when the app can't either, the page isn't left clear there.
  helped.showing.broke('format');
  expect(helped.showing.get()).toMatchObject({ stage: 'failed', failed: { why: 'format' } });
  expect(helped.did.at(-1)).toBe('app off');

  const alone = setup();
  alone.put({});
  await alone.opens('a');
  alone.showing.broke('format');
  await settled();
  expect(alone.showing.get()).toMatchObject({ stage: 'failed', failed: { why: 'format' } });
});

it('a film whose pictures the page drops goes to the app once, and its finished copy may again', async () => {
  const { did, showing, put, opens, takes, driver, along, phone } = setup();
  put({ version: '1' });
  await opens('1');
  showing.struggles();
  showing.struggles();
  expect(did).toEqual(['video loads', 'asks the app about 1']);
  expect(showing.get().on).toBe('video');
  takes();
  expect([showing.get().on, driver(), along()]).toEqual(['app', phone, true]);
  expect(did.slice(2)).toEqual(['video off', 'suited']);
  showing.struggles(); // the app has it already
  put({ version: '2' });
  await opens('2');
  expect(showing.get().on).toBe('video');
  showing.struggles();
  expect(did.at(-1)).toBe('asks the app about 1');
  // Another film: nobody goes along with this one any more.
  put({ key: 'b' }, 2);
  takes();
  expect(showing.get().on).toBe('none');
});

it('a film the app’s own player can’t play after all goes back to the page, and stays there', async () => {
  const inPage = vi.fn(async () => ({ ...AS_IT_IS, sound: 1 }));
  const { showing, put, opens, knows, takes, did, driver, video } = setup({
    suit: async (_, here) => (here ? inPage() : { ...AS_IT_IS, app: LOOK }),
  });
  put({ version: '1' });
  await opens('1');
  showing.struggles();
  takes();
  showing.broke('format');
  await settled();
  expect([showing.get().stage, showing.get().on, driver()]).toEqual(['on', 'video', video]);
  expect(did.slice(-2)).toEqual(['video loads', 'suited']);
  showing.struggles();
  expect(did.at(-1)).toBe('suited');
  // The page can't either.
  showing.broke('format');
  expect(showing.get().failed?.why).toBe('format');

  // The next film starts in the app again. A line that's gone is none of the player's fault.
  knows();
  put({ key: 'b', version: '2' }, 2);
  await opens('2');
  expect(showing.get().on).toBe('app');
  showing.broke('offline');
  await settled();
  expect(showing.get().failed?.why).toBe('offline');
  expect(inPage).toHaveBeenCalledOnce();

  // Nor can the page show every film the app has.
  inPage.mockRejectedValue(new CannotOpen('picture'));
  put({ key: 'c', version: '3' }, 3);
  await opens('3');
  showing.broke('format');
  await settled();
  expect(showing.get()).toMatchObject({ stage: 'failed', failed: { why: 'format' } });
  expect(did.at(-1)).toBe('app off');
});

it('where the page couldn’t keep up with a film, the next one is looked into and starts in the app', async () => {
  const { showing, put, opens, knows, did } = setup({ suit: async () => ({ ...AS_IT_IS, app: LOOK }) });
  knows();
  put({});
  await opens('a');
  expect(showing.get().on).toBe('app');
  expect(did).toEqual(['app loads', 'suited']);
});

it('a finished copy takes over, and only then is what played until now let go', async () => {
  const { put, opens, held, showing, did } = setup();
  put({ version: '1' });
  await opens('1');
  put({ version: '2' });
  expect(held('1')).toBe(true);
  expect(showing.get()).toMatchObject({ stage: 'on', on: 'video' });
  await opens('2');
  expect([held('1'), held('2')]).toEqual([false, true]);
  expect(did).toEqual(['video loads', 'video loads']);
});

it('a copy that doesn’t open changes nothing, and the next film lets go of everything', async () => {
  const { put, opens, refuses, held, showing } = setup();
  put({ version: '1' });
  await opens('1');
  put({ version: '2' });
  await refuses('2');
  expect(showing.get()).toMatchObject({ stage: 'on', on: 'video', opened: { url: '/1' } });
  expect(held('1')).toBe(true);
  put({ version: '3' });
  put({ version: '4' });
  expect([held('1'), held('3'), held('4')]).toEqual([true, false, true]);
  put({ key: 'b', version: '5' }, 2);
  expect(['1', '3', '4', '5'].map(held)).toEqual([false, false, false, true]);
});

it('has no picture to see until its screen was once where the room is, and never hides it after that', async () => {
  const { showing, put, opens } = setup();
  put({});
  await opens('a');
  const sees = (ready: boolean, seeking: boolean, time = 100, moving = true) =>
    showing.arrived({ ready, seeking, time }, moving);
  expect(sees(false, true)).toBe(false);
  expect(sees(true, true)).toBe(false);
  expect(sees(true, false, 97)).toBe(false); // the room is at 100: it'll jump once more
  expect(sees(true, false, 99)).toBe(true);
  expect(sees(false, true)).toBe(true); // a jump: the last picture stays
  put({ key: 'b' }, 2);
  await opens('b', { key: 'b' });
  expect(sees(false, false)).toBe(false);
  expect(sees(true, false, 97, false)).toBe(true); // paused on this device, it's where it should be
});

it('says why a YouTube video and a film from someone’s device don’t go to the TV [Q-331]', async () => {
  const { said, did, toTv, put, opens } = setup();
  await toTv('Living room TV');
  put({});
  await opens('a', { kind: 'youtube' });
  expect(said).toEqual(['YouTube videos can’t go to the TV from here. It plays on this device']);
  put({ key: 'share:1', host: 'ravi' }, 2);
  expect(said[1]).toBe('Shared films can’t go to the TV from here. It plays on this device');
  expect(did).not.toContain('tv loads');
});

it('without the part of Sang that looks into it, a film plays as it is, and says why its sound is missing', async () => {
  let tries = 0;
  const { did, said, showing, put, opens } = setup({
    check: true,
    suit: async () => {
      tries += 1;
      throw new Unfetched(true, null);
    },
  });
  put({});
  await opens('a');
  expect(showing.get()).toMatchObject({ stage: 'on', on: 'video' });
  expect([did, said]).toEqual([['video loads'], []]);
  for (let i = 0; i < 3; i++) {
    showing.lacks('sound');
    await settled();
  }
  expect(said).toEqual([
    'This film’s sound or picture can’t play yet. There’s a new Sang. Load the page again to go on',
  ]);
  expect(tries).toBe(2);
});

it('a film nobody could look into says once that its sound is missing', async () => {
  const { said, showing, put, opens } = setup({ check: true, suit: async () => ({ ...AS_IT_IS, unread: true }) });
  put({});
  await opens('a');
  expect(said).toEqual([]);
  for (let i = 0; i < 3; i++) showing.lacks('sound');
  expect(said).toEqual([
    'There’s no sound. This film may have none, or this browser can’t play it. Keeping a copy in Sang may help',
  ]);
});

it('a film that can’t play without that part says so, and not that this browser can’t', async () => {
  const { showing, put, opens } = setup({
    check: true,
    suit: async () => {
      throw new Unfetched(true, null);
    },
  });
  put({});
  await opens('a');
  showing.broke('format');
  await settled();
  expect(showing.get()).toMatchObject({ stage: 'failed', failed: { why: 'update' } });
});
