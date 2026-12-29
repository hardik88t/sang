import { randomId } from '@sang/kit';
import type { Person } from '@sang/protocol';
import { HOLD_MS } from '@sang/protocol';
import type { Caller, Member } from './types.ts';

/** A seat in the room. Kept in storage as it is, so all of it must survive JSON. */
export interface Seat {
  id: string;
  resume: string;
  account: string;
  name: string;
  device: string;
  companion: boolean;
  joinedAt: number;
  /** The live connection, as the adapter names it. */
  socket: string | null;
  /** When that connection was made, or the last one was. */
  connectedAt: number;
  awaySince: number | null;
  /** When the seat is given up, and what the parts hear then. */
  until: number | null;
  endsAs: 'left' | 'gone';
  hidden: boolean;
  /** The last messages taken that asked for an ack, so a repeat isn't taken twice. */
  seen: string[];
}

const SEEN_KEPT = 64;

export class Members {
  #seats = new Map<string, Seat>();
  #bySocket = new Map<string, string>();
  readonly #newId: (length: number) => string;

  constructor(saved: readonly Seat[] = [], newId: (length: number) => string = randomId) {
    this.#newId = newId;
    for (const seat of saved) this.#put(seat);
  }

  #put(seat: Seat) {
    this.#seats.set(seat.id, seat);
    if (seat.socket) this.#bySocket.set(seat.socket, seat.id);
  }

  all = (): Seat[] => [...this.#seats.values()];
  get = (id: string): Seat | undefined => this.#seats.get(id);
  bySocket(socket: string): Seat | undefined {
    const id = this.#bySocket.get(socket);
    return id === undefined ? undefined : this.#seats.get(id);
  }
  byResume = (resume: string, account: string): Seat | undefined =>
    this.all().find((s) => s.resume === resume && s.account === account);
  /** The connections of one member, of everyone, or of everyone but one. */
  sockets(to: string | 'all' | { except: string }): string[] {
    const meant = (id: string) => (typeof to === 'object' ? id !== to.except : to === 'all' || id === to);
    return this.all().flatMap((s) => (meant(s.id) ? (s.socket ?? []) : []));
  }
  accounts = (): Set<string> => new Set(this.all().map((s) => s.account));

  add(who: Pick<Seat, 'account' | 'name' | 'device' | 'companion'>, { socket, at }: Caller, now: number): Seat {
    const seat: Seat = {
      ...who,
      id: this.#newId(8),
      resume: this.#newId(20),
      joinedAt: now,
      socket,
      connectedAt: at,
      awaySince: null,
      until: null,
      endsAs: 'gone',
      hidden: false,
      seen: [],
    };
    this.#put(seat);
    return seat;
  }

  /** Sits a member on a new connection. Answers the one it replaces, if that was still open. */
  bind(seat: Seat, { socket, at }: Caller): string | null {
    const old = seat.socket;
    if (old) this.#bySocket.delete(old);
    seat.socket = socket;
    seat.connectedAt = at;
    seat.awaySince = null;
    seat.until = null;
    seat.hidden = false;
    this.#bySocket.set(socket, seat.id);
    return old;
  }

  hold(seat: Seat, now: number, ms: number = HOLD_MS, endsAs: Seat['endsAs'] = 'gone') {
    if (seat.socket) this.#bySocket.delete(seat.socket);
    seat.socket = null;
    seat.awaySince = now;
    seat.until = now + ms;
    seat.endsAs = endsAs;
  }

  remove(seat: Seat) {
    if (seat.socket) this.#bySocket.delete(seat.socket);
    this.#seats.delete(seat.id);
  }

  /** false when this message was taken before. */
  first(seat: Seat, cid: string): boolean {
    if (seat.seen.includes(cid)) return false;
    seat.seen.push(cid);
    if (seat.seen.length > SEEN_KEPT) seat.seen.splice(0, seat.seen.length - SEEN_KEPT);
    return true;
  }
}

export const asMember = (s: Seat): Member => ({
  id: s.id,
  account: s.account,
  name: s.name,
  device: s.device,
  companion: s.companion,
  here: s.socket !== null,
  awaySince: s.awaySince,
  joinedAt: s.joinedAt,
});

export const asPerson = (s: Seat): Person => ({
  id: s.id,
  account: s.account,
  name: s.name,
  device: s.device,
  companion: s.companion,
  away: s.socket === null,
});
