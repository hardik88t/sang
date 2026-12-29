import { createStore, derive, type Readable } from '@sang/kit';
import type { Person } from '@sang/protocol';
import type { RoomClient } from '@sang/room-client';

/** here: this device plays the film. companion: it keeps chat, reactions and the call, and another plays it. */
export type Pick = 'here' | 'companion';

/** A second device of one person: which of them plays the film. Kept for this visit to the room. */
export interface Companion {
  /** This device is the companion: it plays no film. */
  readonly on: Readable<boolean>;
  /** They are here on another device already, and haven't said what this one is for. */
  readonly asks: Readable<boolean>;
  pick(pick: Pick): void;
}

export interface CompanionMemory {
  get(): string | null;
  set(pick: Pick): void;
}

/** What they picked in this room, in this tab. */
export const companionMemory = (id: string): CompanionMemory => ({
  get: () => sessionStorage.getItem(`companion:${id}`),
  set: (pick) => sessionStorage.setItem(`companion:${id}`, pick),
});

/** Another device of the same person came before this one, and plays the film. */
export function hereAlready(people: readonly Person[], me: string | null): boolean {
  const mine = people.findIndex((p) => p.id === me);
  const account = people[mine]?.account;
  return people.slice(0, Math.max(0, mine)).some((p) => p.account === account && !p.companion && !p.away);
}

/** Make it before the room is joined, so the room never waits for the film on a companion. */
export function openCompanion(room: RoomClient, memory: CompanionMemory): Companion {
  const was = memory.get();
  const picked = createStore<Pick | null>(was === 'here' || was === 'companion' ? was : null);
  if (picked.get() === 'companion') room.setCompanion(true);
  return {
    on: derive([picked], (pick) => pick === 'companion'),
    asks: derive([picked, room.people, room.me], (pick, people, me) => pick === null && hereAlready(people, me)),
    pick(pick) {
      memory.set(pick);
      picked.set(pick);
      room.setCompanion(pick === 'companion');
    },
  };
}
