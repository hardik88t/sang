import { DurableObject } from 'cloudflare:workers';
import { randomId } from '@sang/kit';
import { CLOSE, PING, PONG } from '@sang/protocol';
import { type Caller, type RoomConfig, RoomCore } from '@sang/room';
import type { FilmNews, PlaybackRoom } from '@sang/sync/room';
import type { Said } from '@sang/words';
import type { Env } from '../core/env.ts';
import { forLog } from '../core/errors.ts';
import type { RoomNow } from '../db/schema/index.ts';
import { answerRoom } from './asks.ts';
import { roomParts } from './parts.ts';
import { forgetRoom, writeNow } from './repo.ts';

/** What the Worker tells a room about itself, each time someone comes in. */
export interface About {
  /** The row in `rooms`. */
  key: string;
  kept: boolean;
  config: RoomConfig;
}
/** Kept with each socket, and there again when the room wakes up. */
interface Attached extends Caller {
  session: string;
}

const EMPTY_MS = 15 * 60_000;
/** The lobby hears of changes at most this often. */
const LOBBY_MS = 5_000;
const NOBODY = JSON.stringify({ people: [], film: null } satisfies RoomNow);
export const OPEN_HEADER = 'x-sang-open';

/**
 * A room as a Durable Object: sockets, storage and the clock for `RoomCore`, and nothing else.
 * It may be put to sleep between any two events, so all that lasts is in `ctx.storage` or with the sockets.
 */
export class RoomObject extends DurableObject<Env> {
  #core: RoomCore | null = null;
  #heardAt = new Map<string, number>();
  /** undefined: not known since the last sleep. */
  #alarmAt: number | null | undefined;
  #coreWakeAt: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  get #kv() {
    return this.ctx.storage.kv;
  }
  get #about(): About | undefined {
    return this.#kv.get<About>('about');
  }

  /** The room, made again from what was kept if it slept. */
  #room(): RoomCore | null {
    if (this.#core) return this.#core;
    const about = this.#about;
    if (!about) return null;
    const core = new RoomCore({
      config: about.config,
      parts: roomParts,
      saved: (key) => this.#kv.get(`room:${key}`),
      callers: this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment() as Attached),
      ports: {
        now: () => Date.now(),
        send: (socket, frame) => this.#socket(socket)?.send(frame),
        sendBytes: (socket, bytes) => this.#socket(socket)?.send(bytes),
        close: (socket, code, reason) => this.#socket(socket)?.close(code, reason),
        lastHeard: (socket) => this.#lastHeard(socket),
        save: (key, value) =>
          value === undefined ? void this.#kv.delete(`room:${key}`) : this.#kv.put(`room:${key}`, value),
        // The last thing of every step, also of one that began with an answer to `ask`.
        wakeAt: (time) => {
          this.#coreWakeAt = time;
          this.#seeTo();
        },
        ask: (kind, input) => answerRoom(this.env, kind, input),
        report: (error, where) => console.error(JSON.stringify({ where, error: forLog(error) })),
      },
    });
    this.#core = core;
    this.#seeTo();
    return core;
  }

  #socket(name: string): WebSocket | undefined {
    return this.ctx.getWebSockets(name).find((ws) => ws.readyState === WebSocket.OPEN);
  }

  #lastHeard(name: string): number | null {
    const ws = this.#socket(name);
    if (!ws) return null;
    const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    return Math.max(ping, this.#heardAt.get(name) ?? (ws.deserializeAttachment() as Attached).at);
  }

  #with<T>(act: (core: RoomCore) => T): T | undefined {
    const core = this.#room();
    return core ? act(core) : undefined;
  }

  /** After every step of the room: the lobby, the alarm and an empty room. */
  #seeTo() {
    const core = this.#core;
    if (!core) return; // it is still being made
    const now = Date.now();
    const times = [this.#coreWakeAt, this.#lobby(core, now), this.#emptySince(core, now)].filter((t) => t !== null);
    this.#setAlarm(times.length ? Math.min(...times) : null);
  }

  #setAlarm(at: number | null) {
    if (at === this.#alarmAt) return;
    this.#alarmAt = at;
    void (at === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(at));
  }

  /** Writes who and what is here for the lobby. Answers when to look again, if it is too soon to write now. */
  #lobby(core: RoomCore, now: number): number | null {
    const is: RoomNow = core.summary();
    const text = JSON.stringify(is);
    const last = this.#kv.get<{ text: string; at: number }>('lobby') ?? { text: NOBODY, at: 0 };
    if (last.text === text) return null;
    if (now - last.at < LOBBY_MS) return last.at + LOBBY_MS;
    this.#kv.put('lobby', { text, at: now });
    const key = this.#about?.key;
    if (key) this.ctx.waitUntil(writeNow(this.env, key, is));
    return null;
  }

  /** A room that isn't kept goes once it has been empty for a while. */
  #emptySince(core: RoomCore, now: number): number | null {
    if (this.#about?.kept !== false || !core.isEmpty()) {
      if (this.#kv.get('emptySince') !== undefined) this.#kv.delete('emptySince');
      return null;
    }
    const since = this.#kv.get<number>('emptySince') ?? now;
    this.#kv.put('emptySince', since);
    return since + EMPTY_MS;
  }

  override async alarm() {
    this.#alarmAt = null;
    const since = this.#kv.get<number>('emptySince');
    const about = this.#about;
    if (about && since !== undefined && Date.now() >= since + EMPTY_MS && this.#room()?.isEmpty()) {
      await forgetRoom(this.env, about.key);
      return this.close();
    }
    this.#with((core) => core.wake());
  }

  // ---- Sockets. Only the Worker calls `fetch`, after it has checked who this is and that they may. ----

  override async fetch(request: Request): Promise<Response> {
    const open = JSON.parse(decodeURIComponent(request.headers.get(OPEN_HEADER) ?? '')) as {
      about: About;
      caller: Pick<Attached, 'account' | 'name' | 'session'>;
    };
    this.#know(open.about);
    const { 0: page, 1: ours } = new WebSocketPair();
    const attached: Attached = { ...open.caller, socket: randomId(10), at: Date.now() };
    this.ctx.acceptWebSocket(ours, [attached.socket]);
    ours.serializeAttachment(attached);
    this.#with((core) => core.open(attached));
    return new Response(null, { status: 101, webSocket: page });
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const { socket } = ws.deserializeAttachment() as Attached;
    this.#heardAt.set(socket, Date.now());
    this.#with((core) =>
      typeof message === 'string' ? core.heard(socket, message) : core.heardBytes(socket, new Uint8Array(message)),
    );
  }

  override webSocketClose(ws: WebSocket, code: number) {
    const { socket } = ws.deserializeAttachment() as Attached;
    this.#heardAt.delete(socket);
    this.#with((core) => core.closed(socket, code));
  }

  override webSocketError(ws: WebSocket) {
    this.webSocketClose(ws, 1006);
  }

  // ---- What the Worker asks for ----

  /** Name, rules or link changed. */
  configure(about: About) {
    if (!this.#about) return; // nobody has ever been in: the next one brings it along
    this.#know(about);
  }

  /** The room is woken as it was, or it wouldn't see what is new about it and would tell nobody. */
  #know(about: About) {
    const core = this.#room();
    this.#kv.put('about', about);
    core?.configure(about.config);
  }

  /** Only these may stay. */
  keepOnly(accounts: string[]) {
    this.#with((core) => core.only((account) => accounts.includes(account)));
  }

  remove(account: string) {
    this.#with((core) => core.only((a) => a !== account));
  }

  kick(account: string, ms: number) {
    this.#with((core) => core.kick(account, ms));
  }

  /** Someone signed out, everywhere or in one session. */
  endSockets(who: { account: string; session?: string }) {
    for (const ws of this.ctx.getWebSockets()) {
      const { socket, account, session } = ws.deserializeAttachment() as Attached;
      if (account === who.account && (!who.session || session === who.session)) this.#with((core) => core.end(socket));
    }
  }

  /** Who put each of these films on or in the queue here? Nobody, to someone who isn't in the room. */
  broughtBy(account: string, films: readonly string[]): string[][] {
    return this.#with((core) => films.map((film) => core.broughtBy(account, film))) ?? [];
  }

  /** A film has a new version, such as a finished copy: if it is on here, everyone goes on with that one. */
  renewFilm(news: FilmNews) {
    this.#with((core) => core.part<PlaybackRoom>('playback').renew(news));
  }

  /** A film nobody here may see any more. If it's on, it stops, and the chat says why. */
  takeOff(film: string, why: Said) {
    this.#with((core) => core.part<PlaybackRoom>('playback').takeOff(film, why));
  }

  /** The room is no more. */
  async close() {
    this.#with((core) => core.only(() => false, CLOSE.gone));
    this.#core?.stop();
    this.#core = null;
    this.#alarmAt = undefined;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
