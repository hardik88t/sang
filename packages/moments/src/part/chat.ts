// The room's chat: the lines, the reactions on them, and who is typing.
import { oneEmoji } from '../emojis';
import type { ChatLine, ChatReact, MomentsToPage, MomentsToRoom, Who } from '../wire';
import type { FilmClock, Member, RoomContext } from './host';

const KEEP = 200;
const TEXT_MOST = 1_000;
const REACTS_MOST = 20;             // kinds on a line, and people on a kind

type In = Extract<MomentsToRoom, { t: `chat.${string}` }>;

/** 83 is "1:23", 3683 is "1:01:23". */
export function clockText(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** One reaction each: another one takes its place, the same one again takes it back. */
export function toggleReact(reacts: readonly ChatReact[], who: Who, emoji: string): ChatReact[] {
  const had = reacts.find((r) => r.who.some((w) => w.id === who.id))?.emoji;
  const rest = reacts.map((r) => ({ ...r, who: r.who.filter((w) => w.id !== who.id) }));
  if (had !== emoji) {
    const same = rest.find((r) => r.emoji === emoji);
    if (same) same.who.push(who);
    else rest.push({ emoji, who: [who] });
  }
  return rest.filter((r) => r.who.length).slice(-REACTS_MOST).map((r) => ({ ...r, who: r.who.slice(-REACTS_MOST) }));
}

export class ChatPart {
  readonly name = 'chat';
  #lines: ChatLine[] = [];
  #count = 0;

  constructor(private readonly ctx: RoomContext<MomentsToPage>, private readonly clock: FilmClock) {}

  restore(saved: { lines: ChatLine[]; count: number } | undefined): void {
    this.#lines = saved?.lines ?? [];
    this.#count = saved?.count ?? 0;
  }
  snapshot() { return { lines: this.#lines, count: this.#count }; }
  greet(): MomentsToPage[] { return [{ t: 'chat.all', lines: this.#lines }]; }

  /** The room itself says something: "Asha joined". */
  say(text: string): void { this.#add({ text }); }

  message(me: Member, msg: In): void {
    if (!this.ctx.rules.chat) {
      if (msg.t !== 'chat.typing') this.ctx.send(me.id, { t: 'chat.off' });
      return;
    }
    const who: Who = { id: me.account, name: me.name };
    if (msg.t === 'chat.typing') this.ctx.send({ except: me.id }, { t: 'chat.typing', from: who });
    else if (msg.t === 'chat.react') this.#react(who, msg.id, msg.emoji);
    else this.#said(me, who, msg.cid, msg.text);
  }

  #said(me: Member, from: Who, cid: string, raw: string): void {
    // It did arrive the first time; only the answer was lost.
    const before = this.#lines.find((l) => l.cid === cid && l.from?.id === from.id);
    if (before) { this.ctx.send(me.id, { t: 'chat.line', line: before }); return; }
    const text = raw.trim().slice(0, TEXT_MOST);
    if (!text) return;
    // "." is this moment of the film, and words may follow it: ". look at that".
    const film = this.clock.film();
    const moment = film ? /^\.(?:\s+([^]*))?$/.exec(text) : null;
    if (!film || !moment) return this.#add({ from, cid, text });
    this.#add({ from, cid, film, text: [clockText(this.clock.position()), moment[1]].filter(Boolean).join(' ') });
  }

  #react(who: Who, id: string, picked: string): void {
    const emoji = oneEmoji(picked);
    const line = this.#lines.find((l) => l.id === id && l.from);
    if (!emoji || !line) return;
    line.reacts = toggleReact(line.reacts ?? [], who, emoji);
    this.ctx.changed();
    this.ctx.send('all', { t: 'chat.reacts', id, reacts: line.reacts });
  }

  #add(line: Omit<ChatLine, 'id' | 'at'>): void {
    const full = { id: String(++this.#count), at: this.ctx.now(), ...line };
    this.#lines = [...this.#lines.slice(1 - KEEP), full];
    this.ctx.changed();
    this.ctx.send('all', { t: 'chat.line', line: full });
  }
}
