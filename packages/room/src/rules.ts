import type { RoomRules, RoomRulesOwn } from '@sang/protocol';

/**
 * What the site allows until its admin says otherwise. In a call everyone sends to everyone, which gets heavy for a
 * phone beyond four.
 */
export const SITE_RULES: RoomRules = { calls: true, chat: true, callMax: 4, maxPeople: 8 };

/** A room's own rules only narrow what the site allows. */
export function roomRules(site: RoomRules, own: RoomRulesOwn, maxPeople: number | null): RoomRules {
  return {
    calls: site.calls && own.calls !== false,
    chat: site.chat && own.chat !== false,
    callMax: Math.max(2, Math.min(site.callMax, own.callMax ?? site.callMax)),
    maxPeople: Math.max(2, Math.min(site.maxPeople, maxPeople ?? site.maxPeople)),
  };
}

/** Messages thrown away before the connection is closed. */
const STRIKES = 200;

interface Pour {
  perSecond: number;
  most: number;
}
const MESSAGES: Pour = { perSecond: 20, most: 200 };
/** A voice is 17 to 50 pieces a second, and comes in a rush after a moment without network. */
const BYTES: Pour = { perSecond: 60, most: 60 };
/** The longest piece of bytes. */
const MOST_BYTES = 1_000;

/** What each connection may still say. */
export class Allowances {
  readonly #messages = new Map<string, Allowance>();
  readonly #bytes = new Map<string, Allowance>();

  message(socket: string, now: number): 'ok' | 'drop' | 'close' {
    return this.#of(this.#messages, socket, now, MESSAGES).take(now);
  }

  /** Bytes too many are only let go: a voice that comes too fast is no reason to send anyone away. */
  bytes(socket: string, now: number, length: number): boolean {
    return length <= MOST_BYTES && this.#of(this.#bytes, socket, now, BYTES).take(now) === 'ok';
  }

  forget(socket: string) {
    this.#messages.delete(socket);
    this.#bytes.delete(socket);
  }

  #of(all: Map<string, Allowance>, socket: string, now: number, pour: Pour): Allowance {
    const allowance = all.get(socket) ?? new Allowance(now, pour);
    all.set(socket, allowance);
    return allowance;
  }
}

/** It fills again with time. */
class Allowance {
  readonly #pour: Pour;
  #left: number;
  #at: number;
  #strikes = 0;

  constructor(now: number, pour: Pour) {
    this.#pour = pour;
    this.#left = pour.most;
    this.#at = now;
  }

  take(now: number): 'ok' | 'drop' | 'close' {
    const { perSecond, most } = this.#pour;
    const passed = Math.max(0, now - this.#at);
    const left = Math.min(most, this.#left + (passed / 1000) * perSecond);
    this.#at = now;
    if (left >= most) this.#strikes = 0;
    if (left >= 1) {
      this.#left = left - 1;
      return 'ok';
    }
    this.#left = left;
    this.#strikes += 1;
    return this.#strikes >= STRIKES ? 'close' : 'drop';
  }
}
