import type { Accepts, Asks, RoomNo, RoomOut, RoomRules, RoomRulesOwn } from '@sang/protocol';
import type { Said } from '@sang/words';

export interface RoomConfig {
  /** What its link ends with. It can change. */
  id: string;
  name: string;
  /** What the site allows. */
  site: RoomRules;
  own: RoomRulesOwn;
  maxPeople: number | null;
}

/** A connection, and whose it is. The adapter has checked the account before the room hears of it. */
export interface Caller {
  socket: string;
  account: string;
  name: string;
  /** When it connected. */
  at: number;
}

export interface Member {
  /** Stays for the visit. */
  readonly id: string;
  /** The username: one person can be here twice, as two members. */
  readonly account: string;
  readonly name: string;
  readonly device: string;
  readonly companion: boolean;
  /** Connected now. false: their seat is held. */
  readonly here: boolean;
  readonly awaySince: number | null;
  readonly joinedAt: number;
}

/** left: on purpose. gone: the connection never came back. removed: by someone who may. */
export type LeaveReason = 'left' | 'gone' | 'removed';

/** What a part may do. */
export interface RoomContext {
  /** The room's clock, ms. */
  now(): number;
  /** Here or held, in the order they came. */
  members(): readonly Member[];
  member(id: string): Member | null;
  /** To one member, to everyone, or to everyone but one. A held seat gets nothing: `greet` catches it up. */
  send(to: string | 'all' | { except: string }, message: RoomOut): void;
  /** Bytes for one member, at once and never kept. Lost when they aren't connected. */
  sendBytes(to: string, bytes: Uint8Array): void;
  /** My state changed: keep it. */
  changed(): void;
  readonly rules: RoomRules;
  /** Tells one member that what they asked for didn't happen. */
  no(to: Member, code: RoomNo, text: Said): void;
  /** A line in the chat from the room itself. */
  say(text: Said): void;
  /** Another part's public side. */
  part<T>(name: string): T;
  /** What only the server can do. Answers later: check that the room still wants it. */
  ask<K extends keyof Asks>(kind: K, input: Asks[K]['in']): Promise<Asks[K]['out']>;
}

/** One area of the room: playback, the queue, the chat, reactions, the call. */
export interface RoomPart<State = unknown, In extends { t: string } = { t: string }> {
  /** Its name in storage and for `ctx.part`. Never changes. */
  readonly name: string;
  /** What it takes. A message that doesn't fit never reaches `message`. */
  readonly accepts: Accepts;
  /** Called once, before anything else. `saved` may be from an older version of the part. */
  restore(saved: State | undefined): void;
  snapshot(): State;
  join?(member: Member): void;
  /** The same visit on a new connection. */
  back?(member: Member): void;
  /** The connection broke; the seat is held. */
  away?(member: Member): void;
  leave?(member: Member, why: LeaveReason): void;
  /** They play the film from now on, or no longer (`member.companion`). */
  companion?(member: Member): void;
  /** Everything a connection that starts now must know. Goes out together with `welcome`. */
  greet?(member: Member): RoomOut[];
  /** Must finish at once. Slow things go through `ctx.ask`. */
  message(member: Member, message: In): void;
  /**
   * Bytes from a page, many times a second: a voice. One part takes them. Nothing is stored after it, so it
   * passes them on or lets them go, and changes nothing.
   */
  bytes?(member: Member, bytes: Uint8Array): void;
  /** `ctx.rules` changed. */
  rules?(): void;
  /** It is `nextWake()` or later. */
  wake?(now: number): void;
  nextWake?(): number | null;
  /** The room says something: only the chat listens. */
  said?(text: string): void;
  /**
   * The accounts that brought this film here, if it's part of what happens here. Anyone can name a film, so the
   * server opens it for whoever is here only while one of these may open it themselves.
   */
  broughtBy?(film: string): string[];
  /** What the lobby shows. */
  film?(): RoomSummary['film'];
}

/** What makes a part. The room calls it once, when it starts or wakes up. */
export type MakePart = (ctx: RoomContext) => RoomPart;

/** What the lobby shows of a room. */
export interface RoomSummary {
  /** Accounts in it, each once. */
  people: string[];
  film: { key: string; title: string; thumb: string | null; playing: boolean } | null;
}

/** What the room stands on: the Durable Object, the page (solo) or a test. `socket` is a name the adapter gives. */
export interface RoomPorts {
  now(): number;
  send(socket: string, frame: string): void;
  sendBytes?(socket: string, bytes: Uint8Array): void;
  close(socket: string, code: number, reason: string): void;
  /** When this socket last said anything, a ping included; null when not known. */
  lastHeard(socket: string): number | null;
  /** Keeps a value. undefined removes it. */
  save(key: string, value: unknown): void;
  wakeAt(time: number | null): void;
  ask<K extends keyof Asks>(kind: K, input: Asks[K]['in']): Promise<Asks[K]['out']>;
  report?(error: unknown, where: string): void;
  /** Makes ids. Tests count instead. */
  id?(length: number): string;
}
