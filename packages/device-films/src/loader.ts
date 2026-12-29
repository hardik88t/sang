import { backoff, type Timers } from '@sang/kit';
import { type Head, look, Trouble, type Why } from './answer.ts';
import { PIECE, pieceAt, pieceEnd, pieceStart } from './pieces.ts';
import { type Loading, plan } from './plan.ts';
import { gapFrom, type Run, type Runs, reach, total, withoutRun, withRun } from './runs.ts';

const KB = 1024;
/** What goes to the player at once. */
const HELPING = 256 * KB;
/** A connection that brings less than this counts as silent. */
const SIGN_OF_LIFE = 16 * KB;
/** How long one may be silent: while the player waits, and while nobody does. */
const SILENT_MS = { hungry: 6000, ahead: 15_000 };
/** Then the player is told, instead of waiting for ever. */
const HUNGRY_MS = 60_000;
const LIMITED_MS = [60_000, 5 * 60_000, 60 * 60_000];
/** Space may be back by then. */
const FULL_MS = 60_000;
/** Many films have their index at the end. Reading there isn't a jump to the end. */
const INDEX = 16 * KB * KB;
/** How far beyond the player a film comes that isn't to be here whole. */
const AHEAD = 64 * KB * KB;

export interface Answer extends Head {
  body: AsyncIterable<Uint8Array>;
}

/** One film's place on this device. */
export interface Disk {
  /** Throws `Trouble('full')` when it doesn't fit. */
  write(piece: number, at: number, bytes: Uint8Array): Promise<void>;
  read(piece: number, at: number, length: number): Promise<Uint8Array>;
  /** It's whole: it never changes again, and others may read it. */
  finish(piece: number): Promise<void>;
  drop(piece: number): Promise<void>;
}

export interface LoaderPorts {
  timers: Timers;
  disk: Disk;
  /** Where the film is now. `stale` was refused: another one, or the same when there's no other. */
  address(stale: string | null): Promise<string>;
  /** Bytes from `from` on, up to `to` or the end. */
  get(url: string, from: number, to: number | null, signal: AbortSignal): Promise<Answer>;
  /** Clears other films. False when none may go. */
  makeRoom(): Promise<boolean>;
  /** Something is different: what's here, or what's wrong. */
  changed(): void;
}

export interface Known {
  size: number | null;
  etag: string | null;
  have: Runs;
}

/** Where the player's bytes go. */
export interface Sink {
  /** Resolves when it wants more. */
  give(bytes: Uint8Array): Promise<void>;
  /** They can't come from here: it has to ask the film's site itself, from this byte on. */
  pass(at: number): void;
}

interface Request extends Loading {
  stop: AbortController;
  /** When it last showed that it's alive, and what it brought since. */
  heard: number;
  since: number;
  silent: boolean;
  /** For its speed. */
  began: number;
  brought: number;
}
interface Reader {
  at: number;
  /** Set while it waits for bytes. */
  wake: (() => void) | null;
}

/**
 * Loads one film to this device, and is the only one that does. The player reads what's here at once; what isn't goes
 * first. Bytes always go to the disk before they go anywhere, so nothing is fetched twice.
 */
export class Loader {
  readonly #ports: LoaderPorts;
  readonly #requests = new Set<Request>();
  #readers: Reader[] = [];
  #known: Known;
  #playAt = 0;
  #goal: 'whole' | 'ahead' = 'whole';
  #isWatched = true;
  /** How far ahead of the player this device has space for, once it's full. What has played makes room for what comes. */
  #room: number | null = null;
  #tries = 0;
  /** Bytes per second. */
  #speed = 0;
  #why: Why | null = null;
  /** Waiting before the next try. Ends the wait early when called. */
  #resting: (() => void) | null = null;
  #closed = false;

  constructor(known: Known, ports: LoaderPorts) {
    this.#known = known;
    this.#ports = ports;
  }

  get known(): Known {
    return this.#known;
  }
  /** What's wrong, if anything. It may still be trying. */
  get why(): Why | null {
    return this.#why;
  }
  /** Not all of it fits here. */
  get tight(): boolean {
    return this.#room !== null;
  }
  /** Bytes a second, while any are coming. */
  get speed(): number {
    return this.#requests.size ? this.#speed : 0;
  }
  get done(): boolean {
    return total(this.#known.have) === this.#known.size;
  }

  /** `isWatched`: someone plays it now. On a full device a download can't do with only a part of the film. */
  start(goal: 'whole' | 'ahead', isWatched = true) {
    this.#goal = goal;
    this.#isWatched = isWatched;
    if (!isWatched) this.#room = null;
    this.#turn();
  }

  /** The connection may be back, or someone asked to try again. */
  poke() {
    this.#tries = 0;
    this.#why = null;
    this.#endRest();
    this.#turn();
  }

  close() {
    this.#closed = true;
    this.#endRest();
    for (const request of this.#requests) request.stop.abort();
    for (const reader of this.#readers) reader.wake?.();
  }

  /** For the player: the bytes from `from` up to `to`, as they come. */
  async read(from: number, to: number, sink: Sink, signal: AbortSignal): Promise<void> {
    const reader: Reader = { at: from, wake: null };
    this.#readers.unshift(reader);
    const wake = () => reader.wake?.();
    signal.addEventListener('abort', wake);
    try {
      while (reader.at < to && !signal.aborted) {
        // The film was deleted, or replaced at its site: the disk has nothing to read any more.
        if (this.#closed) return sink.pass(reader.at);
        const piece = pieceAt(reader.at);
        const end = Math.min(this.#reach(reader.at), to, pieceEnd(piece, to), reader.at + HELPING);
        if (end > reader.at) {
          const bytes = await this.#ports.disk
            .read(piece, reader.at - pieceStart(piece), end - reader.at)
            .catch(() => this.#lost(piece));
          if (!bytes) continue;
          this.#plays(reader.at);
          reader.at = end;
          await sink.give(bytes);
        } else if (!(await this.#wait(reader))) {
          if (!signal.aborted) sink.pass(reader.at);
          return;
        }
      }
    } finally {
      signal.removeEventListener('abort', wake);
      this.#readers = this.#readers.filter((one) => one !== reader);
      this.#turn();
    }
  }

  #reach = (at: number) => reach(this.#known.have, at);

  #plays(at: number) {
    const { size } = this.#known;
    const isIndex = size !== null && at > size - INDEX && this.#playAt < size - 2 * INDEX;
    if (isIndex) return;
    const moved = pieceAt(at) !== pieceAt(this.#playAt);
    this.#playAt = at;
    if (moved) this.#turn();
  }

  /** Until there's something to read at its place. False when that isn't going to happen soon. */
  async #wait(reader: Reader): Promise<boolean> {
    if (this.#closed || this.#isStuck()) return false;
    const { timers } = this.#ports;
    const late = await new Promise<boolean>((resolve) => {
      const stop = timers.after(HUNGRY_MS, () => resolve(true));
      reader.wake = () => {
        stop();
        resolve(false);
      };
      // Someone who presses play shouldn't sit out a wait from before.
      if (this.#why === 'network') this.#endRest();
      this.#turn();
    });
    reader.wake = null;
    return !late && !this.#closed && !this.#isStuck();
  }

  /** Waiting for it makes no sense: the site said no, or there's no place for the bytes. */
  #isStuck = () => this.#why !== null && this.#why !== 'network';

  #turn() {
    if (this.#closed || this.#resting || this.#isStuck()) return;
    const { have, size } = this.#known;
    const { stop, ask } = plan([...this.#requests], {
      have,
      size: size ?? Number.POSITIVE_INFINITY,
      readers: this.#readers.map(({ at, wake }) => ({ at, waits: wake !== null })),
      playAt: this.#playAt,
      ahead: this.#room ?? (this.#goal === 'whole' ? Number.POSITIVE_INFINITY : AHEAD),
      soon: Math.max(HELPING, this.#speed),
    });
    for (const request of stop) request.stop.abort();
    for (const gap of ask) void this.#load(gap);
  }

  async #load([from, to]: Run) {
    const { timers } = this.#ports;
    const request: Request = {
      at: from,
      to,
      stop: new AbortController(),
      heard: timers.now(),
      since: 0,
      silent: false,
      began: 0,
      brought: 0,
    };
    this.#requests.add(request);
    const unwatch = this.#watch(request);
    let wrong: unknown = null;
    try {
      const answer = await this.#ask(request);
      const { size, etag } = this.#known;
      const now = look(answer, { from, to: Number.isFinite(to) && to !== size ? to : null, size, etag });
      this.#known = { ...this.#known, ...now };
      request.to = Math.min(request.to, now.size);
      for await (const bytes of answer.body) {
        if (request.stop.signal.aborted) break;
        this.#hear(request, bytes.length);
        await this.#keep(request, bytes);
        if (request.at >= request.to) break;
      }
      if (request.at < request.to) wrong = new Trouble('network');
    } catch (error) {
      wrong = error;
    } finally {
      unwatch();
      this.#requests.delete(request);
    }
    if (request.stop.signal.aborted && !request.silent) wrong = null;
    request.stop.abort();
    const trouble = wrong === null || wrong instanceof Trouble ? wrong : new Trouble('network');
    if (trouble && !(trouble.why === 'full' && this.#shrink(request.at))) this.#fail(trouble, request.silent);
    else this.#turn();
  }

  /** An address can run out while the film stays the same. */
  async #ask({ at, to, stop }: Request): Promise<Answer> {
    const end = Number.isFinite(to) && to !== this.#known.size ? to : null;
    const url = await this.#ports.address(null);
    stop.signal.throwIfAborted();
    const answer = await this.#ports.get(url, at, end, stop.signal);
    if (![401, 403, 404, 410].includes(answer.status)) return answer;
    const fresh = await this.#ports.address(url);
    return fresh === url ? answer : this.#ports.get(fresh, at, end, stop.signal);
  }

  async #keep(request: Request, bytes: Uint8Array) {
    // Another request may have brought what comes next.
    const gap = gapFrom(this.#known.have, request.at, request.to);
    if (gap?.[0] !== request.at) request.to = request.at;
    else request.to = Math.min(request.to, gap[1]);
    let left = bytes.subarray(0, request.to - request.at);
    while (left.length && !this.#closed) {
      const piece = pieceAt(request.at);
      const end = pieceEnd(piece, this.#known.size ?? Number.POSITIVE_INFINITY);
      const part = left.subarray(0, end - request.at);
      await this.#write(piece, request.at - pieceStart(piece), part);
      const at = request.at + part.length;
      this.#known = { ...this.#known, have: withRun(this.#known.have, request.at, at) };
      request.at = at;
      left = left.subarray(part.length);
      if (this.#reach(pieceStart(piece)) >= end) await this.#ports.disk.finish(piece);
      this.#why = null;
      this.#ports.changed();
      for (const reader of this.#readers) if (this.#reach(reader.at) > reader.at) reader.wake?.();
    }
    this.#turn();
  }

  async #write(piece: number, at: number, bytes: Uint8Array): Promise<void> {
    for (;;) {
      try {
        return await this.#ports.disk.write(piece, at, bytes);
      } catch (error) {
        if (!(error instanceof Trouble) || error.why !== 'full') throw error;
        if (!(await this.#ports.makeRoom()) && !(await this.#dropBehind())) throw error;
      }
    }
  }

  /** What has played makes room for what comes. */
  async #dropBehind(): Promise<boolean> {
    if (!this.#isWatched) return false;
    for (let piece = 0; piece < pieceAt(this.#playAt) - 1; piece++) if (await this.#drop(piece)) return true;
    return false;
  }
  async #drop(piece: number): Promise<boolean> {
    const have = withoutRun(this.#known.have, pieceStart(piece), pieceStart(piece) + PIECE);
    if (total(have) === total(this.#known.have)) return false;
    this.#known = { ...this.#known, have };
    await this.#ports.disk.drop(piece);
    return true;
  }
  /** A file that can't be read is fetched again. */
  async #lost(piece: number): Promise<null> {
    if (!this.#closed) await this.#drop(piece);
    return null;
  }

  /** Nothing fits any more, but there's film for a while: that much ahead is what this device can do. */
  #shrink(at: number): boolean {
    const ahead = at - this.#playAt;
    if (!this.#isWatched || ahead < 2 * PIECE) return false;
    this.#room = ahead - PIECE;
    return true;
  }

  /** A dropped hotspot, or a router that forgot the connection, sends no error: nothing comes any more. */
  #watch(request: Request): () => void {
    const { timers } = this.#ports;
    const tick = () => {
      const feeds = this.#readers.some((reader) => reader.wake);
      if (timers.now() - request.heard >= SILENT_MS[feeds ? 'hungry' : 'ahead']) {
        request.silent = true;
        request.stop.abort();
      } else cancel = timers.after(1000, tick);
    };
    let cancel = timers.after(1000, tick);
    return () => cancel();
  }

  #hear(request: Request, bytes: number) {
    const now = this.#ports.timers.now();
    // From its first bytes on: how long a site takes to answer says nothing about its speed.
    if (!request.began) request.began = now;
    request.brought += bytes;
    if (now - request.began >= 500) this.#speed = (request.brought * 1000) / (now - request.began);
    request.since += bytes;
    if (request.since < SIGN_OF_LIFE) return;
    Object.assign(request, { heard: now, since: 0 });
    this.#tries = 0;
  }

  #fail({ why, wait }: Trouble, silent: boolean) {
    this.#why = why;
    this.#ports.changed();
    if (this.#isStuck()) for (const reader of this.#readers) reader.wake?.();
    // For good, until someone asks again.
    if (why === 'changed' || why === 'refused' || why === 'gone' || why === 'closed') return;
    const n = this.#tries++;
    if (why === 'limited') this.#rest(wait ?? LIMITED_MS[Math.min(n, 2)] ?? 0);
    else if (why === 'full') this.#rest(FULL_MS);
    // One that went silent is worth asking again at once.
    else this.#rest(silent && n === 0 ? 0 : backoff(n));
  }

  #rest(ms: number) {
    this.#endRest();
    const cancel = this.#ports.timers.after(ms, () => {
      this.#resting = null;
      if (this.#isStuck()) this.#why = null;
      this.#turn();
    });
    this.#resting = () => {
      this.#resting = null;
      cancel();
    };
  }
  #endRest() {
    this.#resting?.();
  }
}
