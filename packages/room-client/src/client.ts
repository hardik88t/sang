import { backoff, createStore, type Readable, randomId, realTimers, shallowEqual, type Timers } from '@sang/kit';
import type { Person, RoomIn, RoomInfo, RoomOut, Sent } from '@sang/protocol';
import { CLOSE, FINAL_CLOSES, PING, PING_MS, PONG, SILENT_MS } from '@sang/protocol';
import type { Connect, Connection } from './transport.ts';

/**
 * joining: the first connection. here: in the room. lost: the connection broke and is being made again.
 * ended: over, `code` says why (`CLOSE`); only `join()` starts again.
 */
export type RoomStatus =
  { is: 'joining' | 'here' } | { is: 'lost'; since: number; nextTry: number | null } | { is: 'ended'; code: number };

export interface RoomClientOptions {
  connect: Connect;
  timers?: Timers;
  device?: string;
  companion?: boolean;
  /** Where the secret of this visit is kept, so a page that loads again goes on as the same person. */
  memory?: { get(): string | null; set(resume: string | null): void };
  random?: () => number;
}

type Type = RoomOut['t'];
type Of<T extends Type> = Extract<RoomOut, { t: T }>;

/** The answer to a poke must come this fast, or the connection is made again. */
const POKE_MS = 3_000;
/** Things to deliver that are older than this are not worth it any more. */
const STALE_MS = 60_000;

/**
 * This page's side of a room: it connects, comes back by itself after a break as the same
 * person, and hands messages to whoever listens. What the messages mean is the features' business.
 */
export class RoomClient {
  readonly #options: RoomClientOptions;
  readonly #timers: Timers;
  readonly #status = createStore<RoomStatus>({ is: 'joining' }, shallowEqual);
  readonly #me = createStore<string | null>(null);
  readonly #people = createStore<readonly Person[]>([]);
  readonly #room = createStore<RoomInfo | null>(null);
  readonly #listeners = new Map<string, Set<(message: RoomOut) => void>>();
  readonly #byteListeners = new Set<(bytes: Uint8Array) => void>();
  /** Said, not yet confirmed. */
  readonly #outbox = new Map<string, { message: Sent<RoomIn>; at: number; done: (taken: boolean) => void }>();

  #connection: Connection | null = null;
  #resume: string | null = null;
  #companion: boolean;
  #hidden = false;
  #tries = 0;
  #heardAt = 0;
  #stopTimer: (() => void) | null = null;

  constructor(options: RoomClientOptions) {
    this.#options = options;
    this.#timers = options.timers ?? realTimers;
    this.#companion = options.companion ?? false;
    this.#resume = options.memory?.get() ?? null;
  }

  readonly status: Readable<RoomStatus> = this.#status;
  /** My id among `people`; null before the first welcome. */
  readonly me: Readable<string | null> = this.#me;
  readonly people: Readable<readonly Person[]> = this.#people;
  readonly room: Readable<RoomInfo | null> = this.#room;

  /** Listens to one type of message. Listen before `join`: a room says everything once, right after the welcome. */
  on<T extends Type>(type: T, listener: (message: Of<T>) => void): () => void {
    const set = this.#listeners.get(type) ?? new Set();
    this.#listeners.set(type, set);
    const heard = listener as (message: RoomOut) => void;
    set.add(heard);
    return () => set.delete(heard);
  }

  onBytes(listener: (bytes: Uint8Array) => void): () => void {
    this.#byteListeners.add(listener);
    return () => this.#byteListeners.delete(listener);
  }

  join() {
    if (this.#connection) return;
    this.#status.set({ is: 'joining' });
    this.#open();
  }

  /** Leaves on purpose: the others see it at once. */
  leave() {
    this.#connection?.close(CLOSE.left);
    this.#end(CLOSE.left);
  }

  /** Says something now, or not at all: false when there is no connection. For what is only true now (play, seek, a cursor). */
  send(message: Sent<RoomIn>): boolean {
    if (this.#status.get().is !== 'here' || !this.#connection) return false;
    this.#connection.send(JSON.stringify(message));
    return true;
  }

  /** Bytes, now or not at all: false when there is no connection, or it can't keep up. For voices. */
  sendBytes(bytes: Uint8Array<ArrayBuffer>): boolean {
    return this.#status.get().is === 'here' && (this.#connection?.sendBytes?.(bytes) ?? false);
  }

  /** Says something that must arrive, once, also when the connection breaks in between (a chat line). */
  deliver(message: RoomIn): Promise<boolean> {
    if (this.#status.get().is === 'ended') return Promise.resolve(false);
    const cid = randomId(10);
    const sent: Sent<RoomIn> = Object.assign({ ...message }, { cid });
    return new Promise((done) => {
      this.#outbox.set(cid, { message: sent, at: this.#timers.now(), done });
      this.send(sent);
    });
  }

  setCompanion(on: boolean) {
    this.#companion = on;
    this.send({ t: 'room.companion', on });
  }

  /** The page went out of sight, or came back. */
  setHidden(on: boolean) {
    if (this.#hidden === on) return;
    this.#hidden = on;
    this.send({ t: 'room.hidden', on });
    if (!on) this.poke();
  }

  /** Something suggests the network changed (online, page back in sight): look at once instead of waiting. */
  poke() {
    const status = this.#status.get();
    if (status.is === 'ended') return;
    if (!this.#connection) return this.#open();
    if (status.is !== 'here') return;
    const heardAt = this.#heardAt;
    this.#connection.send(PING);
    this.#after(POKE_MS, () => (this.#heardAt === heardAt ? this.#broke() : this.#beat()));
  }

  // ---- The connection ----

  #after(ms: number, run: () => void) {
    this.#stopTimer?.();
    this.#stopTimer = this.#timers.after(ms, run);
  }

  #open() {
    let mine: Connection | null = null;
    const isMine = () => mine !== null && this.#connection === mine;
    mine = this.#options.connect({
      opened: () => {
        if (isMine()) this.#hello();
      },
      heard: (frame) => {
        if (isMine()) this.#heard(frame);
      },
      heardBytes: (bytes) => {
        if (!isMine()) return;
        this.#heardAt = this.#timers.now();
        for (const listener of this.#byteListeners) listener(bytes);
      },
      closed: (code) => {
        if (isMine()) this.#closed(code);
      },
    });
    this.#connection = mine;
    this.#heardAt = this.#timers.now();
    // A connection that never opens never says so either on some networks.
    this.#after(SILENT_MS, () => this.#broke());
  }

  #hello() {
    const { device } = this.#options;
    const hello: RoomIn = {
      t: 'hello',
      companion: this.#companion,
      ...(device ? { device } : {}),
      ...(this.#resume ? { resume: this.#resume } : {}),
    };
    this.#connection?.send(JSON.stringify(hello));
  }

  /** Every 5 s: ask for a sign of life, and give up on a connection that gave none. */
  #beat() {
    if (this.#timers.now() - this.#heardAt > SILENT_MS) return this.#broke();
    this.#connection?.send(PING);
    this.#after(PING_MS, () => this.#beat());
  }

  /** It says it is open, but nothing comes. */
  #broke() {
    const dead = this.#connection;
    this.#connection = null;
    dead?.close(CLOSE.silent);
    this.#lost();
  }

  #closed(code: number) {
    this.#connection = null;
    if (FINAL_CLOSES.includes(code)) this.#end(code);
    else this.#lost();
  }

  #lost() {
    const now = this.#timers.now();
    const status = this.#status.get();
    // The first try is at once: most breaks are a server that started again.
    const wait =
      this.#tries === 0 ? 0 : backoff(this.#tries - 1, { most: 8_000, random: this.#options.random ?? Math.random });
    this.#tries += 1;
    const since = status.is === 'lost' ? status.since : now;
    this.#status.set({ is: 'lost', since, nextTry: now + wait });
    this.#after(wait, () => {
      this.#status.set({ is: 'lost', since, nextTry: null });
      this.#open();
    });
  }

  #end(code: number) {
    this.#stopTimer?.();
    this.#stopTimer = null;
    this.#connection = null;
    this.#tries = 0;
    if (code !== CLOSE.replaced) {
      this.#resume = null;
      this.#options.memory?.set(null);
    }
    for (const { done } of this.#outbox.values()) done(false);
    this.#outbox.clear();
    this.#status.set({ is: 'ended', code });
  }

  // ---- What the room says ----

  #heard(frame: string) {
    this.#heardAt = this.#timers.now();
    if (frame === PONG) return;
    const read = JSON.parse(frame) as RoomOut | RoomOut[];
    for (const message of Array.isArray(read) ? read : [read]) {
      this.#own(message);
      for (const listener of [...(this.#listeners.get(message.t) ?? [])]) {
        try {
          listener(message);
        } catch (error) {
          // One feature that fails must not keep the message from the others.
          queueMicrotask(() => {
            throw error;
          });
        }
      }
    }
  }

  #own(message: RoomOut) {
    if (message.t === 'welcome') {
      this.#resume = message.resume;
      this.#options.memory?.set(message.resume);
      this.#tries = 0;
      this.#me.set(message.id);
      this.#room.set(message.room);
      this.#people.set(message.people);
      this.#status.set({ is: 'here' });
      if (this.#hidden) this.send({ t: 'room.hidden', on: true });
      this.#deliverAgain();
      this.#after(PING_MS, () => this.#beat());
    } else if (message.t === 'room.people') this.#people.set(message.people);
    else if (message.t === 'room.info') this.#room.set(message.room);
    else if (message.t === 'room.ack') {
      this.#outbox.get(message.cid)?.done(true);
      this.#outbox.delete(message.cid);
    }
  }

  #deliverAgain() {
    const now = this.#timers.now();
    for (const [cid, { message, at, done }] of [...this.#outbox]) {
      if (now - at <= STALE_MS) this.send(message);
      else {
        done(false);
        this.#outbox.delete(cid);
      }
    }
  }
}

declare const queueMicrotask: (run: () => void) => void;
