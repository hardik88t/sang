import { type ChatIn, type ChatLine, type ChatReact, chatAccepts, type Who } from '@sang/protocol/room';
import type { LeaveReason, MakePart, Member, RoomPart } from '@sang/room';
import type { Said } from '@sang/words';
import { clockText } from '../clock.ts';
import { oneEmoji } from '../emojis.ts';
import { onNow } from './onNow.ts';

const KEEP = 200;
/** Kinds of reaction on a line, and people on a kind. */
const REACTS_MOST = 20;

interface ChatState {
  readonly lines: readonly ChatLine[];
  /** Lines ever said: the last one's id. */
  readonly count: number;
}

/** What the chat asks of the call part, which hears later that someone left. */
interface CallPart {
  endsWith(member: string): 'left' | 'ended' | null;
}

/** The room's chat: the lines, the reactions on them, and who is typing. */
export const makeChat: MakePart = (ctx) => {
  let { lines, count }: ChatState = { lines: [], count: 0 };

  const add = (line: Omit<ChatLine, 'id' | 'at'>) => {
    count += 1;
    const full = { id: String(count), at: ctx.now(), ...line };
    lines = [...lines.slice(1 - KEEP), full];
    ctx.changed();
    ctx.send('all', { t: 'chat.line', line: full });
  };

  const say = (from: Who, key: string, raw: string) => {
    const text = raw.trim();
    // The page may send one again without knowing that it came: from a new visit, for one.
    if (!text || lines.some((l) => l.key === key && l.from?.account === from.account)) return;
    // "." is this moment of the film, and words may follow it: ". look at that".
    const moment = /^\.(?:\s+([\s\S]*))?$/.exec(text);
    const now = moment ? onNow(ctx) : null;
    if (!moment || !now) return add({ from, key, text });
    add({ from, key, film: now.film, text: [clockText(now.at), moment[1]].filter(Boolean).join(' ') });
  };

  const react = (who: Who, id: string, picked: string) => {
    const emoji = oneEmoji(picked);
    const line = lines.find((l) => l.id === id && l.from);
    if (!emoji || !line) return;
    const reacts = toggleReact(line.reacts ?? [], who, emoji);
    lines = lines.map((l) => (l === line ? { ...l, reacts } : l));
    ctx.changed();
    ctx.send('all', { t: 'chat.reacts', id, reacts });
  };

  /** People are counted, not devices: a second one comes and goes without a word. */
  const elsewhere = ({ id, account }: Member) => ctx.members().some((m) => m.account === account && m.id !== id);

  const part: RoomPart<ChatState, ChatIn> = {
    name: 'chat',
    accepts: chatAccepts,
    restore: (saved) => {
      if (saved) ({ lines, count } = saved);
    },
    snapshot: () => ({ lines, count }),
    greet: () => [{ t: 'chat.all', lines: [...lines] }],
    said: (text) => add({ text }),
    join: (member) => {
      if (!elsewhere(member))
        add({ text: `${member.name} joined` satisfies Said, moved: { name: member.name, in: true } });
    },
    leave: (member, why) => {
      const { name } = member;
      const text = goodbye(name, why, elsewhere(member), ctx.part<CallPart>('call').endsWith(member.id));
      if (text) add({ text, ...(text === `${name} left` && { moved: { name, in: false } }) });
    },
    message(member, message) {
      if (!ctx.rules.chat) {
        if (message.t !== 'chat.typing') ctx.no(member, 'off', 'Chat is off in this room');
        return;
      }
      const who: Who = { account: member.account, name: member.name };
      if (message.t === 'chat.typing') ctx.send({ except: member.id }, { t: 'chat.typing', from: who });
      else if (message.t === 'chat.react') react(who, message.id, message.emoji);
      else say(who, message.key, message.text);
    },
  };
  return part;
};

function goodbye(name: string, why: LeaveReason, stillHere: boolean, call: 'left' | 'ended' | null): Said | null {
  if (stillHere) return call && `${name} ${call} the call`;
  if (why === 'removed') return `${name} was removed from the room`;
  return `${name} left${call === 'ended' ? ', which ended the call' : call ? ' (and the call)' : ''}`;
}

/** One reaction each: another one takes its place, the same one again takes it back. */
export function toggleReact(reacts: readonly ChatReact[], who: Who, emoji: string): ChatReact[] {
  const isMine = (w: Who) => w.account === who.account;
  const had = reacts.find((r) => r.who.some(isMine))?.emoji;
  const next = reacts.map((r) => ({ ...r, who: r.who.filter((w) => !isMine(w)) }));
  if (had !== emoji) {
    const same = next.find((r) => r.emoji === emoji);
    if (same) same.who.push(who);
    else next.push({ emoji, who: [who] });
  }
  return next
    .filter((r) => r.who.length)
    .slice(-REACTS_MOST)
    .map((r) => ({ ...r, who: r.who.slice(-REACTS_MOST) }));
}
