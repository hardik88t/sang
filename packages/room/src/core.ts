import type { RoomHostIn, RoomInfo, RoomNo, RoomOut } from '@sang/protocol';
import { CLOSE, HIDDEN_SILENT_MS, RELOAD_HOLD_MS, SILENT_MS } from '@sang/protocol';
import type { Said } from '@sang/words';
import * as z from 'zod/mini';
import { Outgoing, readFrame } from './frames.ts';
import { asMember, asPerson, Members, type Seat } from './members.ts';
import { Pace } from './pace.ts';
import { Parts } from './parts.ts';
import { Allowances, roomRules } from './rules.ts';
import type { Caller, LeaveReason, MakePart, RoomConfig, RoomContext, RoomPorts, RoomSummary } from './types.ts';

const HELLO_MS = 15_000;

/**
 * One room. It knows who is here and hands everything else to its parts.
 *
 * It holds no sockets, timers or storage itself, only `RoomPorts`, so the same code runs in the
 * Durable Object, inside one page (watching alone) and in tests. All of its state goes through
 * `save` before an entry point returns: the room can be put to sleep between any two calls.
 */
export class RoomCore {
  readonly #ports: RoomPorts;
  readonly #parts: Parts;
  readonly #pace: Pace;
  #config: RoomConfig;
  #members: Members;
  /** Accounts sent away for a while, and until when. */
  #kicked: Record<string, number>;
  /** Connected, but no `hello` yet. */
  #callers = new Map<string, Caller>();
  readonly #allowed = new Allowances();

  // What an entry point collects and `#finish` carries out.
  #depth = 0;
  #stopped = false;
  #out = new Outgoing();
  #dirty = new Set<string>();
  /** Being let in: hears nothing until its greeting, which holds it all. */
  #greeting: string | null = null;

  constructor(options: {
    config: RoomConfig;
    parts: readonly MakePart[];
    ports: RoomPorts;
    /** What `ports.save` kept, by key. */
    saved?: (key: string) => unknown;
    /** The connections that outlived a sleep. */
    callers?: readonly Caller[];
  }) {
    const { ports, saved = () => undefined, callers = [] } = options;
    this.#ports = ports;
    this.#config = options.config;
    this.#members = new Members((saved('seats') as Seat[] | undefined) ?? [], ports.id);
    this.#pace = new Pace(saved('pace') as ConstructorParameters<typeof Pace>[0]);
    this.#kicked = (saved('kicked') as Record<string, number> | undefined) ?? {};
    this.#parts = new Parts(options.parts, (name) => this.#context(name), ports.report);

    this.#run(() => {
      this.#parts.each('restore', (p) => p.restore(saved(`part:${p.name}`)));
      const live = new Set(callers.map((c) => c.socket));
      for (const c of callers) if (!this.#members.bySocket(c.socket)) this.#callers.set(c.socket, c);
      // Connections that ended while the room wasn't running.
      for (const seat of this.#members.all()) if (seat.socket && !live.has(seat.socket)) this.#hold(seat);
    });
  }

  // ---- What the adapter calls ----

  open(caller: Caller) {
    this.#run(() => void this.#callers.set(caller.socket, caller));
  }

  /** One frame from a page: a message, or a list of them. */
  heard(socket: string, frame: string) {
    this.#run(() => {
      const now = this.#ports.now();
      const messages = readFrame(frame);
      if (!messages) return this.#refuse(socket, 'bad_message', 'That message could not be read');
      for (const message of messages) {
        const taken = this.#allowed.message(socket, now);
        if (taken === 'close') return this.#drop(socket, CLOSE.tooMuch, 'Too many messages');
        if (taken === 'ok') this.#take(socket, message);
      }
    });
  }

  /** Bytes from a page. They change nothing here, so nothing is stored and nobody is woken for them. */
  heardBytes(socket: string, bytes: Uint8Array) {
    const seat = this.#members.bySocket(socket);
    if (this.#stopped || !seat || !this.#allowed.bytes(socket, this.#ports.now(), bytes.length)) return;
    this.#parts.each('bytes', (p) => p.bytes?.(asMember(seat), bytes));
  }

  /** The connection ended, from either side. */
  closed(socket: string, code: number) {
    this.#run(() => {
      this.#forget(socket);
      const seat = this.#members.bySocket(socket);
      if (!seat) return;
      if (code === CLOSE.left || code === 1000) this.#leave(seat, 'left');
      // The page went away: closed, or loading again. A crash or a lost network never says so.
      else if (code === 1001) this.#hold(seat, RELOAD_HOLD_MS, 'left');
      else this.#hold(seat);
    });
  }

  /** Put away for good. An answer a part still waited for changes nothing any more, and nothing is stored or sent. */
  stop() {
    this.#stopped = true;
  }

  /** The time asked for with `wakeAt` has come. Being early or late does no harm. */
  wake() {
    this.#run(() => {
      const now = this.#ports.now();
      if (this.#pace.isDue(now)) this.#checkConnections(now);
      for (const seat of this.#members.all()) {
        if (seat.until !== null && seat.until <= now) this.#leave(seat, seat.endsAs);
      }
      this.#parts.wake(now);
    });
  }

  /** The room's name or rules changed, or the site's did. */
  configure(change: Partial<RoomConfig>) {
    this.#run(() => {
      const before = JSON.stringify(this.info());
      this.#config = { ...this.#config, ...change };
      const info = this.info();
      if (JSON.stringify(info) === before) return;
      this.#send('all', { t: 'room.info', room: info });
      this.#parts.each('rules', (p) => p.rules?.());
    });
  }

  /** Sends away everyone who may no longer be here. */
  only(mayStay: (account: string) => boolean, code: number = CLOSE.removed) {
    this.#run(() => {
      for (const seat of this.#members.all()) {
        if (mayStay(seat.account)) continue;
        const socket = seat.socket;
        this.#leave(seat, 'removed');
        if (socket) this.#drop(socket, code, 'You were removed from the room');
      }
      for (const caller of [...this.#callers.values()]) {
        if (!mayStay(caller.account)) this.#drop(caller.socket, code, 'You were removed from the room');
      }
    });
  }

  /** Ends one connection for good: its owner signed out. */
  end(socket: string, code: number = CLOSE.signedOut) {
    this.#run(() => {
      const seat = this.#members.bySocket(socket);
      if (seat) this.#leave(seat, 'left');
      this.#drop(socket, code, 'Signed out');
    });
  }

  /** Sends someone away; they can't come back for `ms`. */
  kick(account: string, ms: number) {
    this.#run(() => {
      const now = this.#ports.now();
      const still = Object.entries(this.#kicked).filter(([, until]) => until > now);
      this.#kicked = { ...Object.fromEntries(still), [account]: now + ms };
      this.#ports.save('kicked', this.#kicked);
      this.only((a) => a !== account);
    });
  }

  info(): RoomInfo {
    const { id, name, site, own, maxPeople } = this.#config;
    return { id, name, rules: roomRules(site, own, maxPeople) };
  }

  summary(): RoomSummary {
    return { people: [...this.#members.accounts()], film: this.#parts.film() };
  }

  /** Who brought this film here, each once. Nobody, to someone who isn't here themselves. */
  broughtBy(account: string, film: string): string[] {
    return this.#members.accounts().has(account) ? this.#parts.broughtBy(film) : [];
  }

  isEmpty = () => this.#members.all().length === 0;
  part = <T>(name: string): T => this.#parts.get(name) as unknown as T;

  // ---- Messages ----

  #take(socket: string, message: Record<string, unknown>) {
    const { t, cid } = message;
    const entry = typeof t === 'string' ? this.#parts.taking(t) : undefined;
    const seat = this.#members.bySocket(socket);

    if (!entry || typeof t !== 'string')
      return this.#refuse(socket, 'bad_message', 'This version of Sang does not know that message');
    // Said before the welcome, or by someone just removed: the page starts again anyway.
    if (!seat && t !== 'hello') return;

    const read = z.safeParse(entry.schema, message);
    if (!read.success) return this.#refuse(socket, 'bad_message', `"${t}" was not as expected`);
    const checked = { ...(read.data as object), t };

    if (!seat) return this.#hello(socket, checked as Extract<RoomHostIn, { t: 'hello' }>);
    if (typeof cid === 'string' && cid.length <= 40) {
      const first = this.#members.first(seat, cid);
      this.#out.push(socket, { t: 'room.ack', cid });
      if (!first) return;
      this.#dirty.add('seats');
    }
    this.#pace.busy(this.#ports.now());

    const { part } = entry;
    if (part) this.#parts.guard(part, t, (p) => p.message(asMember(seat), checked as { t: string }));
    else this.#own(seat, checked as RoomHostIn);
  }

  #own(seat: Seat, message: RoomHostIn) {
    if (message.t === 'room.companion' && seat.companion !== message.on) {
      seat.companion = message.on;
      this.#parts.each('companion', (p) => p.companion?.(asMember(seat)));
      this.#peopleChanged();
    } else if (message.t === 'room.hidden') {
      seat.hidden = message.on;
      this.#dirty.add('seats');
    }
  }

  #hello(socket: string, hello: Extract<RoomHostIn, { t: 'hello' }>) {
    const caller = this.#callers.get(socket);
    if (!caller) return;
    const now = this.#ports.now();
    const { account, name } = caller;
    if ((this.#kicked[account] ?? 0) > now)
      return this.#drop(socket, CLOSE.removed, 'You were removed from the room for a while');
    const about = { account, name, device: hello.device ?? '', companion: hello.companion ?? false };

    let seat = hello.resume ? this.#members.byResume(hello.resume, account) : undefined;
    const returning = seat !== undefined;
    if (seat) {
      // Held up on its way: this page gave up on it, and is here on a newer one.
      if (caller.at < seat.connectedAt) return this.#drop(socket, CLOSE.silent, 'Too late');
      const old = this.#members.bind(seat, caller);
      if (old) this.#ports.close(old, CLOSE.replaced, 'Open on a newer connection');
      Object.assign(seat, about);
    } else {
      // The same person on the same device, without their secret: the page was closed and opened again.
      for (const s of this.#members.all()) {
        if (s.account === account && s.socket === null && s.device === about.device) this.#leave(s, 'left');
      }
      const accounts = this.#members.accounts();
      if (!accounts.has(account) && accounts.size >= this.info().rules.maxPeople) {
        return this.#drop(socket, CLOSE.full, 'The room is full');
      }
      seat = this.#members.add(about, caller, now);
    }
    this.#callers.delete(socket);
    this.#dirty.add('seats');
    this.#pace.busy(now);

    const member = asMember(seat);
    this.#greeting = socket;
    this.#parts.each('join', (p) => (returning ? p.back?.(member) : p.join?.(member)));
    this.#peopleChanged();
    this.#greeting = null;

    this.#out.push(socket, {
      t: 'welcome',
      id: seat.id,
      resume: seat.resume,
      room: this.info(),
      people: this.#members.all().map(asPerson),
      now,
    });
    this.#parts.each('greet', (p) => {
      for (const message of p.greet?.(member) ?? []) this.#out.push(socket, message);
    });
  }

  // ---- Coming and going ----

  #hold(seat: Seat, ms?: number, endsAs?: Seat['endsAs']) {
    this.#members.hold(seat, this.#ports.now(), ms, endsAs);
    this.#parts.each('away', (p) => p.away?.(asMember(seat)));
    this.#peopleChanged();
  }

  #leave(seat: Seat, why: LeaveReason) {
    if (!this.#members.get(seat.id)) return;
    this.#members.remove(seat);
    seat.socket = null;
    this.#parts.each('leave', (p) => p.leave?.(asMember(seat), why));
    this.#peopleChanged();
  }

  #peopleChanged() {
    this.#dirty.add('seats');
    this.#send('all', { t: 'room.people', people: this.#members.all().map(asPerson) });
  }

  #forget(socket: string) {
    this.#callers.delete(socket);
    this.#allowed.forget(socket);
  }

  /** Closes a connection from this side. A seat on it must have been dealt with first, or it is held. */
  #drop(socket: string, code: number, reason: string) {
    this.#forget(socket);
    this.#out.forget(socket);
    const seat = this.#members.bySocket(socket);
    if (seat) this.#hold(seat);
    this.#ports.close(socket, code, reason);
  }

  /** A phone that lost its network never says goodbye. */
  #checkConnections(now: number) {
    this.#pace.looked(now);
    for (const seat of this.#members.all()) {
      const heard = seat.socket ? this.#ports.lastHeard(seat.socket) : null;
      if (!seat.socket || heard === null) continue;
      if (now - heard > (seat.hidden ? HIDDEN_SILENT_MS : SILENT_MS))
        this.#drop(seat.socket, CLOSE.silent, 'No answer');
    }
    for (const caller of [...this.#callers.values()]) {
      if (now - caller.at > HELLO_MS) this.#drop(caller.socket, CLOSE.silent, 'No answer');
    }
  }

  // ---- What the parts get ----

  #context(name: () => string): RoomContext {
    const core = this;
    return {
      now: () => core.#ports.now(),
      members: () => core.#members.all().map(asMember),
      member: (id) => {
        const seat = core.#members.get(id);
        return seat ? asMember(seat) : null;
      },
      send: (to, message) => core.#run(() => core.#send(to, message)),
      sendBytes: (to, bytes) => {
        for (const socket of core.#members.sockets(to)) core.#ports.sendBytes?.(socket, bytes);
      },
      changed: () => core.#run(() => core.#dirty.add(`part:${name()}`)),
      get rules() {
        return core.info().rules;
      },
      no: (to, code, text) => core.#run(() => core.#send(to.id, { t: 'room.no', code, text })),
      say: (text) => core.#run(() => core.#parts.each('said', (p) => p.said?.(text))),
      part: (other) => core.part(other),
      ask: (kind, input) => (core.#stopped ? new Promise(() => {}) : core.#ports.ask(kind, input)),
    };
  }

  #send(to: string | 'all' | { except: string }, message: RoomOut) {
    for (const socket of this.#members.sockets(to)) if (socket !== this.#greeting) this.#out.push(socket, message);
  }

  #refuse(socket: string, code: RoomNo, text: Said) {
    this.#out.push(socket, { t: 'room.no', code, text });
  }

  // ---- Running ----

  /** Everything that touches the room goes through here: state is stored first, then the messages go out. */
  #run(act: () => void) {
    if (this.#stopped && this.#depth === 0) return;
    this.#depth += 1;
    try {
      act();
    } finally {
      this.#depth -= 1;
      if (this.#depth === 0) this.#finish();
    }
  }

  #finish() {
    const wakeAt = this.#nextWake();
    const dirty = [...this.#dirty];
    this.#dirty.clear();
    if (dirty.includes('seats')) this.#ports.save('seats', this.#members.all());
    const pace = this.#pace.takeChange();
    if (pace) this.#ports.save('pace', pace);
    this.#parts.each('snapshot', (p) => {
      if (dirty.includes(`part:${p.name}`)) this.#ports.save(`part:${p.name}`, p.snapshot());
    });
    this.#out.flush((socket, frame) => this.#ports.send(socket, frame));
    this.#ports.wakeAt(wakeAt);
  }

  #nextWake(): number | null {
    const now = this.#ports.now();
    const seats = this.#members.all();
    const times = [...this.#parts.nextWakes(now), ...seats.flatMap((s) => s.until ?? [])];
    if (this.#callers.size > 0 || seats.some((s) => s.socket)) times.push(this.#pace.next(now));
    return times.length ? Math.min(...times) : null;
  }
}
