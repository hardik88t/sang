// A page's real RoomClient on a test room, with a connection to pull out.
import type { TestPage, TestRoom } from '@sang/room/testing';
import { RoomClient } from './client.ts';
import type { ConnectionEvents } from './transport.ts';

export class TestLine {
  readonly client: RoomClient;
  /** What it says gets lost on its way, though the page doesn't know yet. */
  losing = false;
  #out = false;
  #events: ConnectionEvents | null = null;
  readonly #room: TestRoom;

  constructor(room: TestRoom, account: string, device = '') {
    this.#room = room;
    this.client = new RoomClient({
      timers: room.timers,
      device,
      connect: (events) => {
        this.#events = events;
        const socket = this.#out ? null : room.connect(hearing(events, account), account);
        room.timers.after(0, () => (socket ? events.opened() : events.closed(1006)));
        return {
          send: (say) => {
            if (socket && !this.losing) room.from(socket, { say });
          },
          close: (end) => {
            if (socket) room.from(socket, { end });
          },
        };
      },
    });
  }

  /** Into the room. Make what listens to it first. */
  join() {
    this.client.join();
    this.#room.advance(1);
  }

  /** The network goes, and the page knows it. */
  out() {
    this.#out = true;
    this.#events?.closed(1006);
  }

  back() {
    this.#out = false;
    this.losing = false;
    this.client.poke();
    this.#room.advance(9_000);
  }
}

function hearing(events: ConnectionEvents, account: string): TestPage {
  // One frame after the other, as on a socket: an answer never overtakes what is being read.
  const frames: string[] = [];
  const hear = (messages: unknown[]) => {
    if (frames.push(JSON.stringify(messages)) > 1) return;
    for (const frame of frames) events.heard(frame);
    frames.length = 0;
  };
  const ended = (_socket: string, code: number) => events.closed(code);
  return { account, silent: false, hear, ended } as unknown as TestPage;
}
