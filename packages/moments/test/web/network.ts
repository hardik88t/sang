import type { TestPage, TestRoom } from '@sang/room/testing';
import { type ConnectionEvents, RoomClient } from '@sang/room-client';
import { ChatClient, type Reaction, ReactionsClient } from '../../src/web/index.ts';

/** A page's real clients on a test room, with a connection to pull out. */
export class Page {
  readonly room: RoomClient;
  readonly chat: ChatClient;
  readonly reactions: ReactionsClient;
  readonly seen: Reaction[] = [];
  readonly popped: string[] = [];
  /** What it says gets lost on its way, though the page doesn't know yet. */
  losing = false;
  #out = false;
  #events: ConnectionEvents | null = null;
  readonly #test: TestRoom;
  readonly #account: string;

  constructor(test: TestRoom, account: string, device = '') {
    this.#test = test;
    this.#account = account;
    this.room = new RoomClient({
      timers: test.timers,
      device,
      connect: (events) => {
        this.#events = events;
        const socket = this.#out ? null : test.connect(this.#hearing(events), account);
        test.timers.after(0, () => (socket ? events.opened() : events.closed(1006)));
        return {
          send: (say) => {
            if (socket && !this.losing) test.from(socket, { say });
          },
          close: (end) => {
            if (socket) test.from(socket, { end });
          },
        };
      },
    });
    this.chat = new ChatClient(this.room, test.timers);
    this.reactions = new ReactionsClient(this.room);
    this.reactions.onReaction((r) => this.seen.push(r));
    this.chat.onMessage((l) => this.popped.push(l.text));
    this.room.join();
    test.advance(1);
  }

  #hearing(events: ConnectionEvents): TestPage {
    // One frame after the other, as on a socket: an answer never overtakes what is being read.
    const frames: string[] = [];
    const hear = (messages: unknown[]) => {
      if (frames.push(JSON.stringify(messages)) > 1) return;
      for (const frame of frames) events.heard(frame);
      frames.length = 0;
    };
    return {
      account: this.#account,
      silent: false,
      hear,
      ended: (_socket: string, code: number) => events.closed(code),
    } as unknown as TestPage;
  }

  /** The network goes, and the page knows it. */
  out() {
    this.#out = true;
    this.#events?.closed(1006);
  }

  back() {
    this.#out = false;
    this.losing = false;
    this.room.poke();
    this.#test.advance(9_000);
  }

  get texts() {
    return this.chat.lines
      .get()
      .filter((l) => l.from)
      .map((l) => `${l.from?.name}: ${l.text}${l.still ? ` (${l.still})` : ''}`);
  }
}
