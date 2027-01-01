// People on a real room. What a mic hears and whether two devices find each other is up to the test.
import { TestRoom } from '@sang/room/testing';
import { TestLine } from '@sang/room-client/testing';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { makeCall } from '../../src/part.ts';
import { CallSession, type SoundChoices, type Switches } from '../../src/web/index.ts';
import { aBrowser, Devices } from './browser.ts';

/** Lets everything that is waiting for a promise, or for `ms`, go on. */
export const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function personIn(room: TestRoom, name: string) {
  const line = new TestLine(room, name);
  const sound: SoundChoices = { noise: 'original', headphones: false, ownMic: false };
  const left: Switches[] = [];
  const told: string[] = [];
  const call = new CallSession(line.client, {
    sound: () => sound,
    iceServers: () => [],
    onSwitched: (how) => left.push(how),
    onTurnedOff: (what, by) => told.push(`${what} by ${by}`),
  });
  line.join();
  return {
    line,
    call,
    left,
    told,
    get id() {
      return line.client.me.get() ?? '';
    },
    now: () => call.self.get(),
    /** How the room has it. */
    seat: () => call.seats.get().find((s) => s.id === line.client.me.get()),
    join: async (mic = true, cam = false) => {
      void call.join({ mic, cam });
      await pass();
    },
    choose: async (choices: Partial<SoundChoices>) => {
      Object.assign(sound, choices);
      call.soundChanged();
      await pass();
    },
  };
}
export type Person = ReturnType<typeof personIn>;

/** A room, and a browser with mics and cameras, both new for every test of the file that asks. */
export function aRoom() {
  const devices = new Devices();
  let room: TestRoom;
  beforeEach(() => {
    devices.reset();
    aBrowser(devices);
    room = new TestRoom({ parts: [makeCall], sleepy: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    expect(room.errors).toEqual([]);
  });
  const person = (name: string) => personIn(room, name);
  const two = async (mic = true, cam = false): Promise<[Person, Person]> => {
    const both: [Person, Person] = [person('asha'), person('ben')];
    for (const one of both) await one.join(mic, cam);
    return both;
  };
  return { devices, person, two };
}
