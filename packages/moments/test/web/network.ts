import type { TestRoom } from '@sang/room/testing';
import { TestLine } from '@sang/room-client/testing';
import { ChatClient, type Reaction, ReactionsClient } from '../../src/web/index.ts';

/** A page's chat and reactions on a test room. */
export class Page {
  readonly line: TestLine;
  readonly chat: ChatClient;
  readonly reactions: ReactionsClient;
  readonly seen: Reaction[] = [];
  readonly popped: string[] = [];

  constructor(test: TestRoom, account: string, device = '') {
    this.line = new TestLine(test, account, device);
    this.chat = new ChatClient(this.line.client, test.timers);
    this.reactions = new ReactionsClient(this.line.client);
    this.reactions.onReaction((r) => this.seen.push(r));
    this.chat.onMessage((l) => this.popped.push(l.text));
    this.line.join();
  }

  get texts() {
    return this.chat.lines
      .get()
      .filter((l) => l.from)
      .map((l) => `${l.from?.name}: ${l.text}${l.still ? ` (${l.still})` : ''}`);
  }
}
