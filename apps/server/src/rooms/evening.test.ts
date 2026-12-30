// Evenings nobody would think of: anyone does anything in any order, lines break, time passes. A room as it goes
// live keeps its promises through all of them, seen the way the pages see it.
import type { PlayCommand, QueueCommand, RoomIn, RoomOut } from '@sang/protocol';
import { type TestPage, TestRoom } from '@sang/room/testing';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { roomParts } from './parts.ts';

const PEOPLE_MOST = 3;
const CALL_MOST = 2;
const LENGTH = 100;
/** More people than fit, and one of them on two devices. */
const NAMES = ['asha', 'asha', 'ravi', 'meera', 'kabir'];

type State = Extract<RoomOut, { t: 'pb.state' }>;

const pick = <const T extends readonly unknown[]>(...of: T) => fc.constantFrom(...(of as readonly T[number][]));
const secs = fc.double({ min: 0, max: 2 * LENGTH, noNaN: true });
const press: fc.Arbitrary<PlayCommand> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ do: fc.constant('play' as const) }) },
  {
    weight: 3,
    arbitrary: fc.record({ do: pick('pause', 'hold', 'hold', 'release', 'force') }) as fc.Arbitrary<PlayCommand>,
  },
  fc.record({ do: pick('seek', 'back'), to: secs }) as fc.Arbitrary<PlayCommand>,
  { weight: 2, arbitrary: fc.record({ do: fc.constant('rate' as const), rate: pick(0.5, 1, 1.5) }) },
  fc.record({ do: fc.constant('boost' as const), on: fc.boolean() }),
);
const item = fc.record({ key: pick('url:a', 'url:b', 'url:bad'), title: fc.constant('A film') });
const queue: fc.Arbitrary<QueueCommand> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ do: fc.constant('put' as const), item }) },
  fc.record({ do: fc.constant('add' as const), items: fc.array(item, { minLength: 1, maxLength: 3 }) }),
  fc.record({ do: pick('next', 'clear', 'unshare') }) as fc.Arbitrary<QueueCommand>,
  fc.record({ do: fc.constant('share' as const), title: fc.constant('Holiday') }),
);
const call: fc.Arbitrary<RoomIn> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({
      t: fc.constant('call.join' as const),
      mic: fc.boolean(),
      cam: fc.boolean(),
      video: fc.boolean(),
    }),
  },
  fc.record({ t: fc.constant('call.leave' as const) }),
);
const who = fc.nat(NAMES.length - 1);
/** `old`: said for a film before the one that is on. */
const step = fc.oneof(
  { weight: 3, arbitrary: fc.record({ who, press, old: pick(false, false, true) }) },
  { weight: 2, arbitrary: fc.record({ who, queue }) },
  { weight: 2, arbitrary: fc.record({ who, ready: fc.boolean() }) },
  { weight: 4, arbitrary: fc.constant({ allReady: true as const }) },
  { weight: 2, arbitrary: fc.record({ who, call }) },
  fc.record({ who, chat: pick('hello', 'what a film') }),
  { weight: 3, arbitrary: fc.record({ who, line: pick('drop', 'reload', 'leave', 'back', 'back', 'back') }) },
  fc.record({ who, companion: fc.boolean() }),
  fc.record({ who, ended: fc.constant(true) }),
  fc.record({ rules: fc.record({ calls: fc.boolean(), chat: fc.boolean() }) }),
  { weight: 3, arbitrary: fc.record({ wait: fc.integer({ min: 1, max: 40_000 }) }) },
);
/** Most evenings begin the way evenings do: with a film that everybody has loaded. */
const evening = fc
  .tuple(pick(true, true, false), fc.array(step, { minLength: 5, maxLength: 50, size: 'max' }))
  .map(([film, steps]): Step[] => {
    const start: Step[] = [
      { who: 0, queue: { do: 'put', item: { key: 'url:a', title: 'A film' } } },
      { allReady: true },
    ];
    return film ? [...start, ...steps] : steps;
  });
type Step = typeof step extends fc.Arbitrary<infer S> ? S : never;

/** Where the film is by what a page was told, as its own player works it out. */
const placeAt = (s: State, now: number) =>
  Math.min(s.length ?? Number.POSITIVE_INFINITY, s.pos + (s.running ? (Math.max(0, now - s.at) / 1000) * s.rate : 0));

class Evening {
  readonly room = new TestRoom({
    parts: roomParts,
    config: { maxPeople: PEOPLE_MOST },
    own: { callMax: CALL_MOST },
    asks: {
      'film.open': ({ key, title }) =>
        key === 'url:bad'
          ? { ok: false, text: 'Couldn’t reach that link.' }
          : { ok: true, key, title: title ?? '', kind: 'film', length: LENGTH },
      'progress.save': () => {},
    },
  });
  readonly pages = NAMES.map((name) => this.room.join(name));
  rules = { calls: true, chat: true };
  #ids = 0;
  readonly #off = new Set<TestPage>();

  /** Those who hear what is said now. */
  get here(): TestPage[] {
    return this.pages.filter((p) => !this.#off.has(p) && p.closed === null);
  }
  people(page: TestPage) {
    const last = page.heard.findLast((m) => m.t === 'room.people' || m.t === 'welcome');
    return last && 'people' in last ? last.people : undefined;
  }

  async do(s: Step) {
    if ('wait' in s) this.room.advance(s.wait);
    else if ('rules' in s) {
      this.rules = s.rules;
      this.room.configure({ own: { callMax: CALL_MOST, ...s.rules } });
    } else if ('allReady' in s) for (const page of this.here) this.#ready(page, true);
    else this.#one(this.pages[s.who] as TestPage, s);
    // The made-up answers arrive.
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }

  #ready(page: TestPage, ready: boolean) {
    page.say({ t: 'pb.ready', cue: page.last('pb.state')?.cue ?? 0, ready });
  }

  #one(page: TestPage, s: Extract<Step, { who: number }>) {
    const { turn = 0 } = page.last('pb.state') ?? {};
    const id = ++this.#ids;
    if ('press' in s)
      page.say({
        t: 'pb.cmd',
        id,
        turn: s.old ? Math.max(0, turn - 1) : turn,
        when: this.room.timers.now(),
        cmd: s.press,
      });
    else if ('queue' in s) page.say({ t: 'q.cmd', id, turn, cmd: s.queue });
    else if ('ready' in s) this.#ready(page, s.ready);
    else if ('call' in s) page.say(s.call);
    else if ('chat' in s) page.say({ t: 'chat.say', key: `k${id}`, text: s.chat });
    else if ('companion' in s) page.say({ t: 'room.companion', on: s.companion });
    else if ('ended' in s) page.say({ t: 'pb.ended', turn });
    else {
      if (s.line === 'back') this.#off.delete(page);
      else this.#off.add(page);
      if (s.line === 'back') page.connect();
      else if (s.line === 'leave') page.leave();
      else page.drop(s.line === 'reload' ? 1001 : 1006);
    }
  }

  /** What a page that comes in now would be told, by what this one knows. The clock and the rest of its talk aside. */
  known(page: TestPage) {
    const state = page.last('pb.state');
    const place = state && Math.round(placeAt(state, this.room.timers.now()) * 1000);
    const { t: _, now: __, rev: ___, waiting, ...film } = state ?? ({} as State);
    return {
      film,
      // While it's paused nobody waits, and nobody is told how that list goes on.
      waiting: film.playing ? waiting : [],
      place,
      on: page.last('pb.film')?.film,
      queue: page.last('q.state'),
      seats: page.last('call.seats')?.seats,
      people: this.people(page),
    };
  }
}

const evenings = (check: (e: Evening, steps: Step[]) => Promise<void>, numRuns = 150) =>
  fc.assert(
    fc.asyncProperty(evening, async (steps) => {
      const e = new Evening();
      await check(e, steps);
      expect(e.room.errors).toEqual([]);
    }),
    { numRuns },
  );

it('while it runs the film moves by speed and time, and else it stands still', () =>
  evenings(async (e, steps) => {
    // What a page was told before must lead to what it is told next.
    for (const s of steps) {
      const before = e.here.map((page) => ({ page, state: page.last('pb.state'), told: page.heard.length }));
      await e.do(s);
      for (const { page, state, told } of before) {
        let last = state;
        for (const m of page.heard.slice(told)) {
          if (m.t !== 'pb.state') continue;
          expect(m.pos).toBeGreaterThanOrEqual(0);
          expect(m.pos).toBeLessThanOrEqual(m.length ?? Number.POSITIVE_INFINITY);
          // The same film without a jump, on a line that held.
          if (last && m.cue === last.cue && !m.over && !last.over && !('line' in s))
            expect(placeAt(m, m.now)).toBeCloseTo(placeAt(last, m.now), 3);
          last = m;
        }
      }
    }
  }));

it('waits only for someone who is here and watches, and not without end', () =>
  evenings(async (e, steps) => {
    for (const s of steps) {
      await e.do(s);
      const [page] = e.here;
      const state = page?.last('pb.state');
      if (!page || !state) continue;
      const host = page.last('pb.film')?.film?.host;
      const watching = (e.people(page) ?? []).filter((p) => !p.away && (!p.companion || p.id === host));
      for (const { id } of state.waiting) expect(watching.map((p) => p.id)).toContain(id);
      const mayRun = page.last('pb.film')?.film && state.playing && !state.over && !state.hold && watching.length > 0;
      if (mayRun && state.unable.length < watching.length) expect(state.running).toBe(state.waiting.length === 0);
      else expect(state.running).toBe(false);
    }
    e.room.advance(30_000); // nobody says a word
    for (const page of e.here) {
      const state = page.last('pb.state');
      // While it's paused nobody waits, and the room sleeps.
      if (state?.playing) expect(state.waiting).toEqual([]);
    }
  }));

it('never has more people or cameras than allowed, and nobody in the call who isn’t in the room', () =>
  evenings(async (e, steps) => {
    for (const s of steps) {
      await e.do(s);
      for (const page of e.here) {
        const people = e.people(page) ?? [];
        const seats = page.last('call.seats')?.seats ?? [];
        expect(new Set(people.map((p) => p.account)).size).toBeLessThanOrEqual(PEOPLE_MOST);
        expect(seats.length).toBeLessThanOrEqual(CALL_MOST);
        for (const { id } of seats) expect(people.map((p) => p.id)).toContain(id);
      }
    }
  }));

it('what the room’s rules forbid reaches nobody', () =>
  evenings(async (e, steps) => {
    for (const s of steps) {
      const told = e.pages.map((p) => p.heard.length);
      await e.do(s);
      const news = e.pages.flatMap((p, i) => p.heard.slice(told[i]));
      if (!e.rules.chat) for (const m of news) if (m.t === 'chat.line') expect(m.line.from).toBeUndefined();
      if (!e.rules.calls) for (const m of news) if (m.t === 'call.seats') expect(m.seats).toEqual([]);
    }
  }));

it('everybody ends up knowing the same, as if they had come in just now', () =>
  evenings(async (e, steps) => {
    for (const s of steps) {
      await e.do(s);
      const known = e.here.map((page) => e.known(page));
      for (const one of known) expect(one).toEqual(known[0]);
    }
    // A page that loads again is told everything anew. Not the one a shared film comes from: the room waits for it.
    const page = e.here.find((p) => p.id !== p.last('pb.film')?.film?.host);
    if (!page) return;
    page.say({ t: 'room.companion', on: true }); // coming back changes nothing for the film then
    const before = e.known(page);
    page.connect({ companion: true });
    expect(e.known(page)).toEqual(before);
  }));

it('a press for a film that is no longer on changes nothing', () =>
  evenings(async (e, steps) => {
    for (const s of steps) {
      const [page] = e.here;
      const before = page?.last('pb.state');
      await e.do(s);
      if (!page || !('press' in s) || !s.old || !before?.turn) continue;
      const { turn, cue, playing, over, rate, hold, boost } = before;
      expect(page.last('pb.state')).toMatchObject({ turn, cue, playing, over, rate, hold, boost });
    }
  }));
