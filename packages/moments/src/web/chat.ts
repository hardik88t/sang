import { createStore, type Readable, randomId, realTimers, type Timers } from '@sang/kit';
import type { ChatLine, Who } from '@sang/protocol/room';
import type { RoomClient } from '@sang/room-client';
import { meIn } from './me.ts';

const KEEP = 200;
const TYPING_EVERY_MS = 3_000;
const TYPING_LASTS_MS = 4_500;

export interface ShownLine extends ChatLine {
  /** Yours, and not in the room: still on its way, or given up on until you try `again`. */
  still?: 'waiting' | 'failed';
}

/**
 * The chat as the page has it: the room's lines, the ones still on their way, who is typing and how much
 * wasn't read. A line sent while the connection is away waits, and goes once.
 */
export class ChatClient {
  readonly #room: RoomClient;
  readonly #timers: Timers;
  readonly #lines = createStore<readonly ShownLine[]>([]);
  readonly #typing = createStore<readonly string[]>([], (a, b) => a.join('\n') === b.join('\n'));
  readonly #unread = createStore(0);
  readonly #watchers = new Set<(line: ChatLine) => void>();
  readonly #typers = new Map<string, { name: string; stop: () => void }>();
  readonly #stops: (() => void)[];
  #said: readonly ChatLine[] = [];
  #mine: readonly ShownLine[] = [];
  #open = false;
  #typedAt = Number.NEGATIVE_INFINITY;
  #started = false;
  /** What's in the box, not sent yet: still there when the chat is closed and opened. */
  draft = '';

  /** Make it before the room is joined. */
  constructor(room: RoomClient, timers: Timers = realTimers) {
    this.#room = room;
    this.#timers = timers;
    this.#stops = [
      room.on('chat.all', ({ lines }) => this.#all(lines)),
      room.on('chat.line', ({ line }) => this.#line(line)),
      room.on('chat.typing', ({ from }) => this.#types(from)),
      room.on('chat.reacts', ({ id, reacts }) => {
        this.#said = this.#said.map((l) => (l.id === id ? { ...l, reacts } : l));
        this.#draw();
      }),
    ];
  }

  get lines(): Readable<readonly ShownLine[]> {
    return this.#lines;
  }
  /** The names of the others who are typing now. */
  get typing(): Readable<readonly string[]> {
    return this.#typing;
  }
  /** Messages from the others since the chat was last in sight. */
  get unread(): Readable<number> {
    return this.#unread;
  }
  /** This person, as the chat knows them. */
  get me(): Who | null {
    return meIn(this.#room);
  }

  /** Each message from somebody else as it comes, for the pop-ups over the film. */
  onMessage(watch: (line: ChatLine) => void): () => void {
    this.#watchers.add(watch);
    return () => this.#watchers.delete(watch);
  }

  /** Whether the chat is in sight. */
  shown(open: boolean) {
    this.#open = open;
    if (open) this.#unread.set(0);
  }

  say(raw: string): boolean {
    const text = raw.trim();
    const from = this.me;
    if (!text || !from) return false;
    const key = randomId();
    this.#typedAt = Number.NEGATIVE_INFINITY;
    this.#mine = [...this.#mine, { id: key, key, at: this.#timers.now(), from, text, still: 'waiting' }];
    this.#draw();
    void this.#send(key, text);
    return true;
  }

  /** Tries again with a line that didn't get there. */
  again(key: string) {
    const line = this.#mine.find((l) => l.key === key && l.still === 'failed');
    if (!line) return;
    this.#is(key, 'waiting');
    void this.#send(key, line.text);
  }

  react(id: string, emoji: string) {
    this.#room.send({ t: 'chat.react', id, emoji });
  }

  /** At each key, while there's something in the box. */
  typed() {
    if (this.#timers.now() - this.#typedAt <= TYPING_EVERY_MS) return;
    this.#typedAt = this.#timers.now();
    this.#room.send({ t: 'chat.typing' });
  }

  dispose() {
    for (const stop of this.#stops) stop();
    for (const { stop } of this.#typers.values()) stop();
    this.#typers.clear();
    this.#watchers.clear();
  }

  async #send(key: string, text: string) {
    // Taken: it came back as a line of the room, or the room said why not.
    if (await this.#room.deliver({ t: 'chat.say', key, text })) this.#arrived(new Set([key]));
    else this.#is(key, 'failed');
  }

  #is(key: string, still: 'waiting' | 'failed') {
    this.#mine = this.#mine.map((l) => (l.key === key ? { ...l, still } : l));
    this.#draw();
  }

  #arrived(keys: ReadonlySet<string | undefined>) {
    const left = this.#mine.filter((l) => !keys.has(l.key));
    if (left.length === this.#mine.length) return;
    this.#mine = left;
    this.#draw();
  }

  // The first thing the room says, and again each time the connection is back.
  #all(lines: readonly ChatLine[]) {
    const had = new Set(this.#said.map((l) => l.id));
    const missed = this.#started ? lines.filter((l) => !had.has(l.id) && this.#fromOther(l)).length : 0;
    this.#started = true;
    this.#said = lines;
    this.#count(missed);
    this.#draw();
    this.#arrived(new Set(lines.filter((l) => l.from && !this.#fromOther(l)).map((l) => l.key)));
  }

  #line(line: ChatLine) {
    if (this.#said.some((l) => l.id === line.id)) return;
    const other = this.#fromOther(line);
    this.#said = [...this.#said.slice(1 - KEEP), line];
    if (line.from && !other) this.#mine = this.#mine.filter((l) => l.key !== line.key);
    this.#draw();
    if (line.from) this.#stopsTyping(line.from.account);
    if (!other) return;
    this.#count(1);
    for (const watch of this.#watchers) watch(line);
  }

  #fromOther(line: ChatLine): boolean {
    return Boolean(line.from && line.from.account !== this.me?.account);
  }
  #count(more: number) {
    if (!this.#open) this.#unread.update((n) => n + more);
  }
  #draw() {
    this.#lines.set([...this.#said, ...this.#mine]);
  }

  #types({ account, name }: Who) {
    if (account === this.me?.account) return; // your other device
    this.#typers.get(account)?.stop();
    this.#typers.set(account, {
      name,
      stop: this.#timers.after(TYPING_LASTS_MS, () => this.#stopsTyping(account)),
    });
    this.#names();
  }
  #stopsTyping(account: string) {
    this.#typers.get(account)?.stop();
    if (this.#typers.delete(account)) this.#names();
  }
  #names() {
    this.#typing.set([...this.#typers.values()].map((t) => t.name));
  }
}
