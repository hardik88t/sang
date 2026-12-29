import type { RoomRules, RoomRulesOwn } from '@sang/protocol';

export const SITE_RULES: RoomRules = { calls: true, chat: true, callMax: 8, maxPeople: 20 };

/** A room's own rules only narrow what the site allows. */
export function roomRules(site: RoomRules, own: RoomRulesOwn, maxPeople: number | null): RoomRules {
  return {
    calls: site.calls && own.calls !== false,
    chat: site.chat && own.chat !== false,
    callMax: Math.max(2, Math.min(site.callMax, own.callMax ?? site.callMax)),
    maxPeople: Math.max(2, Math.min(site.maxPeople, maxPeople ?? site.maxPeople)),
  };
}

const PER_SECOND = 20;
const BURST = 200;
/** Messages thrown away before the connection is closed. */
const STRIKES = 200;

/** How much one connection may say. It fills again at 20 messages a second. */
export class Allowance {
  #left = BURST;
  #at: number;
  #strikes = 0;

  constructor(now: number) {
    this.#at = now;
  }

  take(now: number): 'ok' | 'drop' | 'close' {
    const passed = Math.max(0, now - this.#at);
    const left = Math.min(BURST, this.#left + (passed / 1000) * PER_SECOND);
    this.#at = now;
    if (left >= BURST) this.#strikes = 0;
    if (left >= 1) {
      this.#left = left - 1;
      return 'ok';
    }
    this.#left = left;
    this.#strikes += 1;
    return this.#strikes >= STRIKES ? 'close' : 'drop';
  }
}
