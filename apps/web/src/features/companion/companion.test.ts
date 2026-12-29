import { TestRoom } from '@sang/room/testing';
import { describe, expect, test } from 'vitest';
import { pageIn } from '../../../test/page.ts';
import { type CompanionMemory, openCompanion, type Pick } from './companion.ts';

const remembers = (kept: Pick | null = null): CompanionMemory & { kept: () => Pick | null } => ({
  get: () => kept,
  set: (pick) => {
    kept = pick;
  },
  kept: () => kept,
});

function device(room: TestRoom, account: string, memory = remembers()) {
  const page = pageIn(room, account);
  const companion = openCompanion(page.client, memory);
  page.join();
  return { ...page, companion, memory };
}

describe('a second device', () => {
  test('is asked what it is for; the first one is not', () => {
    const room = new TestRoom();
    const laptop = device(room, 'asha');
    const phone = device(room, 'asha');
    const other = device(room, 'ravi');
    expect([laptop, phone, other].map((d) => d.companion.asks.get())).toEqual([false, true, false]);
  });

  test('as a companion the room knows it plays no film, and it isn’t asked again [Q-104]', () => {
    const room = new TestRoom();
    const laptop = device(room, 'asha');
    const phone = device(room, 'asha');
    phone.companion.pick('companion');
    room.advance(1);
    expect(phone.companion.on.get()).toBe(true);
    expect(phone.companion.asks.get()).toBe(false);
    expect(laptop.client.people.get().map((p) => p.companion)).toEqual([false, true]);
    // The page loads again: the room hears it in the first thing it says.
    const again = device(room, 'asha', phone.memory);
    expect(again.companion.on.get()).toBe(true);
    expect(again.client.people.get().at(-1)?.companion).toBe(true);
  });

  test('can play the film here too', () => {
    const room = new TestRoom();
    device(room, 'asha');
    const phone = device(room, 'asha');
    phone.companion.pick('here');
    expect(phone.companion.asks.get()).toBe(false);
    expect(phone.companion.on.get()).toBe(false);
    expect(phone.memory.kept()).toBe('here');
  });

  test('isn’t asked beside a companion, nor beside one whose connection is gone', () => {
    const room = new TestRoom();
    const first = device(room, 'asha');
    first.companion.pick('companion');
    room.advance(1);
    expect(device(room, 'asha').companion.asks.get()).toBe(false);

    const next = new TestRoom();
    device(next, 'asha').cut();
    next.advance(1);
    expect(device(next, 'asha').companion.asks.get()).toBe(false);
  });
});
