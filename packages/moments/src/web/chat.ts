// The chat as the page has it: the room's lines, the ones still on their way, who is
// typing and how much wasn't read. A line sent while the connection is away waits and
// goes once.
import type { ChatLine, MomentsToPage, MomentsToRoom, Who } from '../wire';
import { createStore, type Store } from './store';

const KEEP = 200;
const TYPING_EVERY_MS = 3_000;
const TYPING_LASTS_MS = 4_500;

export interface ShownLine extends ChatLine {
  /** Not in the room yet. */
  waiting?: true;
}

export interface ChatOptions {
  /** To the room. False when it can't be sent now. */
  send: (msg: MomentsToRoom) => boolean;
  me: () => Who;
  now?: () => number;
}

type In = Extract<MomentsToPage, { t: `chat.${string}` }>;

export class ChatClient {
  readonly #opts: ChatOptions;
  readonly #now: () => number;
  readonly #lines = createStore<readonly ShownLine[]>([]);
  readonly #typing = createStore<readonly string[]>([]);
  readonly #unread = createStore(0);
  readonly #heard = new Set<(line: ChatLine) => void>();
  readonly #typers = new Map<string, { name: string; timer: ReturnType<typeof setTimeout> }>();
  #room: readonly ChatLine[] = [];
  #waiting: readonly ShownLine[] = [];
  #open = false;
  #typedAt = -Infinity;
  #started = false;
  /** What's in the box, not sent yet: still there when the chat is closed and opened. */
  draft = '';

  constructor(opts: ChatOptions) {
    this.#opts = opts;
    this.#now = opts.now ?? Date.now;
  }

  get lines(): Store<readonly ShownLine[]> { return this.#lines; }
  /** The names of the others who are typing now. */
  get typing(): Store<readonly string[]> { return this.#typing; }
  /** Messages from the others since the chat was last in sight. */
  get unread(): Store<number> { return this.#unread; }

  /** Each message from somebody else as it comes, for the pop-ups over the film. */
  onMessage(fn: (line: ChatLine) => void): () => void {
    this.#heard.add(fn);
    return () => { this.#heard.delete(fn); };
  }

  /** Whether the chat is in sight. */
  shown(open: boolean): void {
    this.#open = open;
    if (open) this.#unread.set(0);
  }

  say(raw: string): boolean {
    const text = raw.trim();
    if (!text) return false;
    const cid = crypto.randomUUID();
    this.#typedAt = -Infinity;
    this.#waiting = [...this.#waiting, { id: cid, cid, at: this.#now(), from: this.#opts.me(), text, waiting: true }];
    this.#draw();
    this.#opts.send({ t: 'chat.say', cid, text });
    return true;
  }

  react(id: string, emoji: string): void { this.#opts.send({ t: 'chat.react', id, emoji }); }

  /** At each key, while there's something in the box. */
  typed(): void {
    if (this.#now() - this.#typedAt <= TYPING_EVERY_MS) return;
    this.#typedAt = this.#now();
    this.#opts.send({ t: 'chat.typing' });
  }

  receive(msg: In): void {
    switch (msg.t) {
      case 'chat.all': return this.#all(msg.lines);
      case 'chat.line': return this.#line(msg.line);
      case 'chat.reacts':
        this.#room = this.#room.map((l) => (l.id === msg.id ? { ...l, reacts: msg.reacts } : l));
        return this.#draw();
      case 'chat.typing': return this.#types(msg.from);
      case 'chat.off':
        // The room turned the chat off meanwhile: these will never get there.
        this.#waiting = [];
        return this.#draw();
    }
  }

  dispose(): void {
    for (const { timer } of this.#typers.values()) clearTimeout(timer);
    this.#typers.clear();
    this.#heard.clear();
  }

  // The first thing the room says, and again each time the connection is back.
  #all(lines: readonly ChatLine[]): void {
    const had = new Set(this.#room.map((l) => l.id));
    const missed = this.#started ? lines.filter((l) => !had.has(l.id) && this.#fromOther(l)).length : 0;
    this.#started = true;
    this.#room = lines;
    this.#count(missed);
    const there = new Set(lines.map((l) => l.cid).filter(Boolean));
    this.#waiting = this.#waiting.filter((l) => !there.has(l.cid));
    this.#draw();
    for (const { cid, text } of this.#waiting) this.#opts.send({ t: 'chat.say', cid: cid!, text });
  }

  #line(line: ChatLine): void {
    if (this.#room.some((l) => l.id === line.id)) return;
    this.#room = [...this.#room.slice(1 - KEEP), line];
    if (line.cid) this.#waiting = this.#waiting.filter((l) => l.cid !== line.cid);
    this.#draw();
    if (line.from) this.#stops(line.from.id);
    if (!this.#fromOther(line)) return;
    this.#count(1);
    for (const fn of this.#heard) fn(line);
  }

  #fromOther(line: ChatLine): boolean { return Boolean(line.from && line.from.id !== this.#opts.me().id); }
  #count(more: number): void { if (more && !this.#open) this.#unread.set(this.#unread.get() + more); }
  #draw(): void { this.#lines.set([...this.#room, ...this.#waiting]); }

  #types({ id, name }: Who): void {
    if (id === this.#opts.me().id) return;             // your other device
    clearTimeout(this.#typers.get(id)?.timer);
    this.#typers.set(id, { name, timer: setTimeout(() => this.#stops(id), TYPING_LASTS_MS) });
    this.#names();
  }
  #stops(id: string): void {
    const had = this.#typers.get(id);
    if (!had) return;
    clearTimeout(had.timer);
    this.#typers.delete(id);
    this.#names();
  }
  #names(): void {
    const names = [...this.#typers.values()].map((t) => t.name);
    if (names.join('\n') !== this.#typing.get().join('\n')) this.#typing.set(names);
  }
}
