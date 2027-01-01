// The room's part on its own: what it says, what it keeps, and when it asks to be woken.
import type { Doing as FilmDoing, NotReady, PlayCommand, QueueCommand, RoomIn } from '@sang/protocol';
import { TestRoom } from '@sang/room/testing';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { makePlayback, type PlaybackRoom } from '../src/index.ts';

type Page = ReturnType<TestRoom['join']>;

/** Lets the made-up answers arrive. */
const answers = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

function setup(sleepy: boolean, length: number | null = 100) {
  const places: unknown[] = [];
  const room = new TestRoom({
    parts: [makePlayback],
    sleepy,
    asks: {
      'film.open': ({ key, title, account }) =>
        key === 'url:bad'
          ? { ok: false, text: 'Couldn’t reach that link.' }
          : {
              ok: true,
              key,
              title: title || `${key} by ${account}`,
              kind: 'film',
              ...(length === null ? {} : { length }),
            },
      'progress.save': (place) => void places.push(place),
    },
  });
  let ids = 0;
  const now = (page: Page) => page.last('pb.state');
  const turn = (page: Page) => now(page)?.turn ?? 0;
  return {
    room,
    places,
    press: (page: Page, cmd: PlayCommand) =>
      page.say({ t: 'pb.cmd', id: ++ids, turn: turn(page), when: room.timers.now(), cmd }),
    ask: (page: Page, cmd: QueueCommand) => page.say({ t: 'q.cmd', id: ++ids, turn: turn(page), cmd }),
    ready: (page: Page, ready = true, why?: NotReady) =>
      page.say({ t: 'pb.ready', cue: now(page)?.cue ?? 0, ready, ...(why ? { why } : {}) }),
    async on(...pages: Page[]) {
      this.ask(pages[0] as Page, { do: 'put', item: { key: 'url:x', title: 'X' } });
      await answers();
      for (const p of pages) this.ready(p);
    },
  };
}

describe.each([
  ['awake', false],
  ['asleep after every step', true],
])('the playback part, %s', (_, sleepy) => {
  it('tells a newcomer all of it at once', async () => {
    const s = setup(sleepy);
    const ann = s.room.join('ann');
    await s.on(ann);
    const bob = s.room.join('bob');
    expect(bob.heard.map((m) => m.t).slice(0, 4)).toEqual(['welcome', 'pb.film', 'pb.state', 'q.state']);
    expect(bob.last('pb.film')?.film).toMatchObject({ key: 'url:x', title: 'X' });
    expect(bob.last('q.state')?.now).toMatchObject({ key: 'url:x', by: { account: 'ann' } });
  });

  it('says the film, the state and the queue only when each changed', async () => {
    const s = setup(sleepy);
    const ann = s.room.join('ann');
    await s.on(ann);
    ann.clear();
    s.ready(ann);
    ann.say({ t: 'pb.time', a: 5 });
    expect(ann.heard).toEqual([{ t: 'pb.time', a: 5, b: s.room.timers.now() }]);
    s.room.advance(20_000);
    expect(ann.heard).toHaveLength(1);
    s.ask(ann, { do: 'add', items: [{ key: 'url:y', title: 'Y' }] });
    expect(ann.heard.slice(1).map((m) => m.t)).toEqual(['q.state', 'pb.ack']);
  });

  it('says how the film goes on each device that plays it, when that changed', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    await s.on(ann, bob);
    const turn = ann.last('pb.film')?.turn ?? 0;
    const say = (page: Page, doing: FilmDoing, about = turn) => page.say({ t: 'pb.doing', turn: about, doing });
    say(bob, { pct: 40, slow: 'load', weak: true });
    const id = (page: Page) => page.last('welcome')?.id ?? '';
    expect(ann.last('pb.doing')?.of).toEqual({ [id(bob)]: { pct: 40, slow: 'load', weak: true } });
    ann.clear();
    say(bob, { pct: 40, slow: 'load', weak: true });
    expect(ann.heard).toEqual([]);
    // Whoever comes in hears it too.
    expect(s.room.join('cleo').last('pb.doing')?.of[id(bob)]).toMatchObject({ weak: true });
    // Another film: the percentage was about the one before, the internet wasn't.
    s.ask(ann, { do: 'put', item: { key: 'url:z', title: 'Z' } });
    await answers();
    expect(ann.last('pb.doing')?.of).toEqual({ [id(bob)]: { weak: true } });
    // A phone that plays no film has nothing to say about one.
    bob.say({ t: 'room.companion', on: true });
    expect(ann.last('pb.doing')?.of).toEqual({});
  });

  it('takes a film’s length from a device that plays it, once [Q-107]', async () => {
    const s = setup(sleepy, null);
    const ann = s.room.join('ann');
    await s.on(ann);
    const { turn = 0, length } = ann.last('pb.state') ?? {};
    expect(length).toBeNull();
    const beside = s.room.join('bob', { companion: true });
    beside.say({ t: 'pb.length', turn, secs: 5 });
    ann.say({ t: 'pb.length', turn: turn + 1, secs: 6 });
    expect(ann.last('pb.state')?.length).toBeNull();
    ann.say({ t: 'pb.length', turn, secs: 90 });
    expect(ann.last('pb.state')?.length).toBe(90);
    ann.say({ t: 'pb.length', turn, secs: 7 });
    s.press(ann, { do: 'pause' });
    expect(ann.last('pb.state')).toMatchObject({ playing: false, length: 90 });
  });

  it('a film that plays on nobody’s device stands still', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    s.ask(ann, { do: 'put', item: { key: 'url:x', title: 'X' } });
    await answers();
    s.ready(ann, false, 'no');
    expect(ann.last('pb.state')).toMatchObject({ running: false, waiting: [{ name: 'bob' }] });
    s.ready(bob, false, 'no');
    s.room.advance(60_000);
    expect(ann.last('pb.state')).toMatchObject({
      running: false,
      pos: 0,
      waiting: [],
      unable: [{ name: 'ann' }, { name: 'bob' }],
    });
    s.ready(bob);
    expect(ann.last('pb.state')).toMatchObject({ running: true, unable: [{ name: 'ann' }] });
  });

  it('tells who asked why a film didn’t open, and nobody else', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    s.ask(ann, { do: 'put', item: { key: 'url:bad', title: '' } });
    await answers();
    expect(ann.last('room.no')).toMatchObject({ text: 'Couldn’t reach that link.' });
    expect(bob.last('room.no')).toBeUndefined();
    expect(ann.last('pb.state')?.opening).toBeNull();
  });

  it('opens a film for whoever queued it, whoever presses', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    s.ask(ann, { do: 'add', items: [{ key: 'url:y', title: '' }] });
    s.ask(bob, { do: 'jump', item: bob.last('q.state')?.items[0]?.id ?? '' });
    await answers();
    expect(bob.last('pb.film')?.film?.title).toBe('url:y');
  });

  it('says who brought a film, to someone who is here: naming one doesn’t make it theirs to open', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    const brought = (film: string, account = 'bob') => s.room.core.broughtBy(account, film);
    s.ask(ann, { do: 'add', items: [{ key: 'url:y', title: '' }] });
    expect(brought('url:y')).toEqual(['ann']);
    s.ask(bob, { do: 'jump', item: bob.last('q.state')?.items[0]?.id ?? '' });
    expect(brought('url:y')).toEqual(['ann']); // while it opens
    await answers();
    expect(brought('url:y')).toEqual(['ann']); // while it's on
    s.ask(bob, { do: 'add', items: [{ key: 'url:y', title: '' }] });
    expect(brought('url:y')).toEqual(['ann', 'bob']);
    s.ask(bob, { do: 'put', item: { key: 'url:w', title: '' } });
    expect(brought('url:w')).toEqual(['bob']);
    await answers();
    expect(brought('url:y')).toEqual(['bob', 'ann']); // it was on before
    expect(brought('url:y', 'eve')).toEqual([]);
    expect(brought('url:z')).toEqual([]);
  });

  it('keeps how far everyone got: now and then, on a pause, at a new film, and when someone leaves', async () => {
    const s = setup(sleepy, 1_000);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    s.room.join('ann', { companion: true });
    await s.on(ann, bob);
    s.room.advance(40_000);
    expect(s.places).toHaveLength(2);
    expect(s.places[0]).toMatchObject({ accounts: ['ann', 'bob'], key: 'url:x', length: 1_000 });
    s.press(ann, { do: 'pause' });
    expect(s.places).toHaveLength(3);
    bob.leave();
    expect(s.places[3]).toMatchObject({ accounts: ['bob'] });
    s.press(ann, { do: 'seek', to: 500 });
    s.ask(ann, { do: 'put', item: { key: 'url:y', title: 'Y' } });
    await answers();
    expect(s.places.at(-1)).toMatchObject({ accounts: ['ann'], key: 'url:x', at: 500 });
  });

  it('keeps the place of someone who drops out as they saw it, once', async () => {
    const s = setup(sleepy, 1_000);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    await s.on(ann, bob);
    s.room.advance(10_000);
    bob.drop();
    expect(s.places).toMatchObject([{ accounts: ['bob'] }]);
    s.room.advance(31_000);
    expect(ann.last('pb.state')?.pausedFor).toBe('bob');
    const bobs = s.places.filter((p) => (p as { accounts: string[] }).accounts.includes('bob')) as { at: number }[];
    expect(bobs.at(-1)?.at).toBeLessThan(11);
  });

  it('stands still while the only one watching is cut off, and goes on from there', async () => {
    const s = setup(sleepy, 1_000);
    const ann = s.room.join('ann');
    await s.on(ann);
    s.room.advance(10_000);
    ann.drop();
    s.room.advance(20_000);
    ann.connect();
    s.ready(ann);
    expect(ann.last('pb.state')).toMatchObject({ running: true, playing: true });
    expect(ann.last('pb.state')?.pos).toBeCloseTo(10, 0);
  });

  it('a phone that plays no film any more isn’t waited for [Q-105]', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    s.ask(ann, { do: 'put', item: { key: 'url:x', title: 'X' } });
    await answers();
    s.ready(ann);
    expect(ann.last('pb.state')?.running).toBe(false);
    bob.say({ t: 'room.companion', on: true });
    expect(ann.last('pb.state')).toMatchObject({ running: true, waiting: [] });
  });

  it('waits for a companion only while the film comes from it [Q-105]', async () => {
    const s = setup(sleepy);
    const [ann, bob] = [s.room.join('ann'), s.room.join('bob')];
    const waited = () => bob.last('pb.state')?.waiting.map((w) => w.name);
    s.ask(ann, { do: 'share', title: 'Holiday' });
    ann.say({ t: 'room.companion', on: true });
    expect(waited()).toEqual(['ann', 'bob']);
    s.ask(ann, { do: 'put', item: { key: 'url:x', title: 'X' } });
    await answers();
    expect(waited()).toEqual(['bob']);
  });

  it('stops a film that was deleted, takes it out of the queue, and goes on with what’s next', async () => {
    const s = setup(sleepy);
    const ann = s.room.join('ann');
    await s.on(ann); // url:x
    const later = [
      { key: 'url:y', title: 'Y' },
      { key: 'url:x', title: 'X' },
    ];
    s.ask(ann, { do: 'add', items: later });
    const takeOff = (key: string) =>
      s.room.step((core) => core.part<PlaybackRoom>('playback').takeOff(key, 'the admin deleted it'));
    takeOff('url:x');
    await answers();
    expect(ann.last('pb.film')?.film).toMatchObject({ key: 'url:y' });
    expect(ann.last('q.state')?.items).toEqual([]);
    takeOff('url:y');
    await answers();
    expect(ann.last('pb.film')?.film).toBeNull();
  });

  it('takes a newer version of the film that is on, and has everyone load it anew', async () => {
    const s = setup(sleepy);
    const ann = s.room.join('ann');
    await s.on(ann);
    s.room.advance(5_000);
    const cue = ann.last('pb.state')?.cue ?? 0;
    const renew = (key: string, until: number | null) =>
      s.room.step((core) => core.part<PlaybackRoom>('playback').renew({ key, version: '2', length: 100, until }));
    renew('url:other', 60);
    expect(ann.last('pb.film')?.film?.version).toBeUndefined();
    renew('url:x', 60);
    expect(ann.last('pb.film')?.film).toMatchObject({ title: 'X', version: '2', length: 100, until: 60 });
    expect(ann.last('pb.state')).toMatchObject({ cue: cue + 1, running: false, playing: true });
    expect(ann.last('pb.state')?.pos).toBeCloseTo(5, 0);
    renew('url:x', null);
    expect(ann.last('pb.film')?.film).not.toHaveProperty('until');
    expect(ann.last('pb.state')?.cue).toBe(cue + 1);
  });

  it('passes the direct way on only between who shares a film and who watches [Q-145]', () => {
    const s = setup(sleepy);
    const [ann, bob, eve] = [s.room.join('ann'), s.room.join('bob'), s.room.join('eve')];
    const peer = (from: Page, to: Page) => {
      to.clear();
      from.say({ t: 'pb.peer', to: to.id, data: { k: 'want' } });
      return to.last('pb.peer');
    };
    expect(peer(bob, ann)).toBeUndefined();
    s.ask(ann, { do: 'share', title: 'Holiday' });
    expect(peer(bob, ann)).toEqual({ t: 'pb.peer', from: bob.id, data: { k: 'want' } });
    expect(peer(ann, eve)).toBeDefined();
    expect(peer(bob, eve)).toBeUndefined();
  });

  it('never asks to be woken for nothing', async () => {
    const s = setup(sleepy, 60);
    const part = () => s.room.core.part<ReturnType<typeof makePlayback>>('playback').nextWake?.();
    expect(part()).toBeNull();
    const ann = s.room.join('ann');
    expect(part()).toBeNull();
    s.ask(ann, { do: 'put', item: { key: 'url:x', title: 'X' }, play: false });
    expect(part()).toBe(s.room.timers.now() + 30_000);
    await answers();
    expect(part()).toBeNull(); // paused: nothing happens by itself
    s.press(ann, { do: 'play' });
    s.ready(ann);
    expect(part()).toBe(s.room.timers.now() + 15_000);
    ann.leave();
    expect(part()).toBeNull();
  });
});

// Whatever people do, a room put to sleep after every step says the same as one that never sleeps, and its state makes sense.
type Doing =
  | {
      do: 'join' | 'back' | 'drop' | 'leave' | 'ended' | 'play' | 'pause' | 'put' | 'add' | 'next' | 'share';
      who: number;
    }
  | { do: 'ready'; who: number; ready: boolean; why: NotReady }
  | { do: 'seek'; who: number; to: number }
  | { do: 'wait'; ms: number };
const who = fc.nat(2);
const doing: fc.Arbitrary<Doing> = fc.oneof(
  fc.record({
    do: fc.constantFrom(
      'join',
      'back',
      'drop',
      'leave',
      'ended',
      'play',
      'pause',
      'put',
      'add',
      'next',
      'share',
    ) as fc.Arbitrary<'join'>,
    who,
  }),
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant('ready' as const),
      who,
      ready: fc.boolean(),
      why: fc.constantFrom<NotReady[]>('load', 'tap', 'no'),
    }),
  },
  fc.record({ do: fc.constant('seek' as const), who, to: fc.integer({ min: 0, max: 110 }) }),
  fc.record({ do: fc.constant('wait' as const), ms: fc.integer({ min: 1, max: 30_000 }) }),
);

async function play(steps: Doing[], sleepy: boolean) {
  const s = setup(sleepy);
  const pages = ['ann', 'bob', 'eve'].map((name) => s.room.join(name));
  for (const d of steps) {
    if (d.do === 'wait') s.room.advance(d.ms);
    else {
      const page = pages[d.who] as Page;
      const turn = page.last('pb.state')?.turn ?? 0;
      const say = (m: RoomIn) => page.say(m);
      if (d.do === 'join' || d.do === 'back') page.connect();
      else if (d.do === 'drop') page.drop();
      else if (d.do === 'leave') page.leave();
      else if (d.do === 'ended') say({ t: 'pb.ended', turn });
      else if (d.do === 'ready') s.ready(page, d.ready, d.why);
      else if (d.do === 'seek') s.press(page, { do: 'seek', to: d.to });
      else if (d.do === 'play' || d.do === 'pause') s.press(page, { do: d.do });
      else if (d.do === 'put') s.ask(page, { do: 'put', item: { key: 'url:x', title: 'X' } });
      else if (d.do === 'add') s.ask(page, { do: 'add', items: [{ key: 'url:y', title: 'Y' }] });
      else if (d.do === 'next') s.ask(page, { do: 'next' });
      else s.ask(page, { do: 'share', title: 'Holiday' });
    }
    await answers();
    for (const page of pages) {
      const v = page.last('pb.state');
      if (!v) continue;
      expect(v.running && (!v.playing || v.over || v.hold !== null || v.waiting.length > 0)).toBe(false);
      expect(v.pos).toBeGreaterThanOrEqual(0);
      expect(v.pos).toBeLessThanOrEqual(v.length ?? Number.POSITIVE_INFINITY);
    }
  }
  return { heard: pages.map((p) => p.heard), errors: s.room.errors, places: s.places };
}

it('says the same whether or not it slept in between, and never nonsense', () =>
  fc.assert(
    fc.asyncProperty(fc.array(doing, { maxLength: 40 }), async (steps) => {
      const [awake, sleepy] = [await play(steps, false), await play(steps, true)];
      expect(sleepy).toEqual(awake);
      expect(awake.errors).toEqual([]);
    }),
    { numRuns: 150 },
  ));
