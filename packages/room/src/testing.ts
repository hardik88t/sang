import { FakeTimers } from '@sang/kit';
import type { Asks, RoomIn, RoomOut, RoomRulesOwn } from '@sang/protocol';
import { RoomCore } from './core.ts';
import { SITE_RULES } from './rules.ts';
import type { Caller, MakePart, RoomConfig } from './types.ts';

declare const structuredClone: <T>(value: T) => T;

type Answers = { [K in keyof Asks]?: (input: Asks[K]['in']) => Asks[K]['out'] | Promise<Asks[K]['out']> };
type MessageType = RoomOut['t'];

export interface TestRoomOptions {
  parts?: readonly MakePart[];
  config?: Partial<RoomConfig>;
  own?: RoomRulesOwn;
  /** Put the room to sleep after every step. A part that keeps something outside its snapshot fails then. */
  sleepy?: boolean;
  /** What the server would answer. */
  asks?: Answers;
}

/**
 * A room with pages in it, on made-up time.
 *
 *   const room = new TestRoom({ parts: [makePlayback] });
 *   const ann = room.join('ann');
 *   ann.say({ t: 'pb.cmd', do: 'play' });
 *   room.advance(1000);
 *   expect(ann.last('pb.state')).toMatchObject({ playing: true });
 */
export class TestRoom {
  readonly timers = new FakeTimers();
  readonly pages: TestPage[] = [];
  readonly errors: unknown[] = [];
  /** How often it stored something. */
  saves = 0;
  readonly #options: TestRoomOptions;
  readonly #store = new Map<string, unknown>();
  readonly #open = new Map<string, { page: TestPage; caller: Caller; heardAt: number }>();
  #config: RoomConfig;
  #core: RoomCore;
  #sockets = 0;
  #ids = 0;
  #wakeAt: number | null = null;

  constructor(options: TestRoomOptions = {}) {
    this.#options = options;
    this.#config = {
      id: 'test',
      name: 'Test room',
      site: SITE_RULES,
      own: options.own ?? {},
      maxPeople: null,
      ...options.config,
    };
    this.#core = this.#start();
  }

  get core(): RoomCore {
    return this.#core;
  }
  /** When the room wants to be woken. */
  get wakeAt(): number | null {
    return this.#wakeAt;
  }

  #start(): RoomCore {
    return new RoomCore({
      config: this.#config,
      parts: this.#options.parts ?? [],
      saved: (key) => structuredClone(this.#store.get(key)),
      callers: [...this.#open.values()].map((o) => o.caller),
      ports: {
        now: this.timers.now,
        send: (socket, frame) => {
          const read = JSON.parse(frame) as RoomOut | RoomOut[];
          this.#open.get(socket)?.page.hear(Array.isArray(read) ? read : [read]);
        },
        sendBytes: (socket, bytes) => void this.#open.get(socket)?.page.heardBytes.push(bytes.slice()),
        close: (socket, code) => {
          const open = this.#open.get(socket);
          this.#open.delete(socket);
          open?.page.ended(socket, code);
        },
        lastHeard: (socket) => this.#open.get(socket)?.heardAt ?? null,
        save: (key, value) => {
          this.saves += 1;
          this.#store.set(key, structuredClone(value));
        },
        wakeAt: (time) => {
          this.#wakeAt = time;
        },
        ask: async (kind, input) => {
          const answer = this.#options.asks?.[kind];
          if (!answer) throw new Error(`This test has no answer for "${kind}"`);
          return answer(input);
        },
        report: (error) => void this.errors.push(error),
        id: () => `id${++this.#ids}`,
      },
    });
  }

  /** The object is thrown away and made again from what it stored. The connections stay. */
  sleep() {
    this.#core.stop();
    this.#core = this.#start();
  }

  /** Runs one step, and puts the room to sleep after it when it is a sleepy one. */
  step(act: (core: RoomCore) => void) {
    act(this.#core);
    if (this.#options.sleepy) this.sleep();
  }

  configure(change: Partial<RoomConfig>) {
    this.#config = { ...this.#config, ...change };
    this.step((core) => core.configure(change));
  }

  connect(page: TestPage, account: string): string {
    const socket = `s${++this.#sockets}`;
    const caller = { socket, account, name: account, at: this.timers.now() };
    this.#open.set(socket, { page, caller, heardAt: this.timers.now() });
    this.step((core) => core.open(caller));
    return socket;
  }

  /** What a page says, or its connection ending. */
  from(socket: string, what: { say: string } | { bytes: Uint8Array } | { end: number }) {
    const open = this.#open.get(socket);
    if (!open) return;
    open.heardAt = this.timers.now();
    if ('end' in what) this.#open.delete(socket);
    this.step((core) => {
      if ('say' in what) core.heard(socket, what.say);
      else if ('bytes' in what) core.heardBytes(socket, what.bytes);
      else core.closed(socket, what.end);
    });
  }

  join(account: string, about: Partial<Extract<RoomIn, { t: 'hello' }>> = {}): TestPage {
    const page = new TestPage(this, account);
    this.pages.push(page);
    page.connect(about);
    return page;
  }

  /** Moves time on. Pages ping by themselves unless they are `silent`; the room wakes when it asked to. */
  advance(ms: number) {
    const end = this.timers.now() + ms;
    while (this.timers.now() < end) {
      const now = this.timers.now();
      const next = Math.min(end, now + 1000, Math.max(now, this.#wakeAt ?? end));
      this.timers.advance(Math.max(1, next - now));
      for (const open of this.#open.values()) if (!open.page.silent) open.heardAt = this.timers.now();
      if (this.#wakeAt !== null && this.#wakeAt <= this.timers.now()) this.step((core) => core.wake());
    }
  }
}

export class TestPage {
  readonly account: string;
  /** All it heard, oldest first. */
  heard: RoomOut[] = [];
  heardBytes: Uint8Array[] = [];
  /** The code its connection was closed with. */
  closed: number | null = null;
  /** Its network is gone, but nobody noticed yet. */
  silent = false;
  readonly #room: TestRoom;
  #socket: string | null = null;
  #resume: string | undefined;
  #id = '';

  constructor(room: TestRoom, account: string) {
    this.#room = room;
    this.account = account;
  }

  get id(): string {
    return this.#id;
  }

  connect(about: Partial<Extract<RoomIn, { t: 'hello' }>> = {}) {
    this.closed = null;
    this.silent = false;
    this.#socket = this.#room.connect(this, this.account);
    this.say({ t: 'hello', ...(this.#resume ? { resume: this.#resume } : {}), ...about });
  }

  say(...messages: (RoomIn & { cid?: string })[]) {
    this.raw(JSON.stringify(messages.length === 1 ? messages[0] : messages));
  }
  raw(frame: string) {
    if (this.#socket) this.#room.from(this.#socket, { say: frame });
  }
  sayBytes(bytes: Uint8Array) {
    if (this.#socket) this.#room.from(this.#socket, { bytes });
  }

  /** The connection breaks (1006), the page goes away (1001), or the person leaves (4000). */
  drop(code = 1006) {
    const socket = this.#socket;
    this.#socket = null;
    if (socket) this.#room.from(socket, { end: code });
  }
  leave() {
    this.drop(4000);
  }

  hear(messages: RoomOut[]) {
    if (this.silent) return;
    for (const m of messages) {
      if (m.t === 'welcome') {
        this.#id = m.id;
        this.#resume = m.resume;
      }
      this.heard.push(m);
    }
  }
  ended(socket: string, code: number) {
    // An older connection of this page, closed because it came back on a newer one.
    if (this.#socket !== null && this.#socket !== socket) return;
    this.closed = code;
    this.#socket = null;
  }

  all<T extends MessageType>(t: T): Extract<RoomOut, { t: T }>[] {
    return this.heard.filter((m): m is Extract<RoomOut, { t: T }> => m.t === t);
  }
  last<T extends MessageType>(t: T): Extract<RoomOut, { t: T }> | undefined {
    return this.all(t).at(-1);
  }
  clear() {
    this.heard = [];
    this.heardBytes = [];
  }
}
