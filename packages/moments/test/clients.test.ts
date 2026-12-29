import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPart, ReactionsPart } from '../src/part';
import type { Member } from '../src/part/host';
import { ChatClient, ReactionsClient, type Reaction } from '../src/web';
import type { MomentsToPage, MomentsToRoom, Who } from '../src/wire';

// Pages with the room's real parts between them, and a connection to pull out.
interface Page { member: Member; chat: ChatClient; reactions: ReactionsClient; seen: Reaction[]; popped: string[]; up: boolean }
let pages: Page[];
let chat: ChatPart;
let reactions: ReactionsPart;
let film: string | null;
/** What a page sends gets lost on its way, though the page doesn't know yet. */
let losing: boolean;

const give = (page: Page, msg: MomentsToPage) => {
  if (!page.up) return;
  const copy = structuredClone(msg);
  if (copy.t === 'react.show' || copy.t === 'react.marks') page.reactions.receive(copy);
  else page.chat.receive(copy);
};
function page(id: string, name: string, account = id): Page {
  const me: Who = { id: account, name };
  const send = (msg: MomentsToRoom) => {
    if (!self.up) return false;
    if (losing) return true;
    if (msg.t === 'react.send') reactions.message(self.member, msg);
    else chat.message(self.member, msg);
    return true;
  };
  const self: Page = {
    member: { id, account, name, companion: false, here: true }, up: true, seen: [], popped: [],
    chat: new ChatClient({ send, me: () => me }), reactions: new ReactionsClient({ send, me: () => me }),
  };
  self.reactions.onReaction((r) => self.seen.push(r));
  self.chat.onMessage((l) => self.popped.push(l.text));
  pages.push(self);
  greet(self);
  return self;
}
const greet = (p: Page) => { p.up = true; for (const msg of [...chat.greet(), ...reactions.greet()]) give(p, msg); };
const texts = (p: Page) => p.chat.lines.get().map((l) => `${l.from?.name ?? ''}: ${l.text}${l.waiting ? ' (waiting)' : ''}`);

beforeEach(() => {
  vi.useFakeTimers();
  pages = []; film = 'f1'; losing = false;
  const ctx = {
    now: Date.now, members: () => pages.map((p) => p.member), changed: () => {}, rules: { chat: true },
    send: (to: string | { except: string }, msg: MomentsToPage) => {
      for (const p of pages) if (to === 'all' || (typeof to === 'string' ? p.member.id === to : p.member.id !== to.except)) give(p, msg);
    },
  } as never;
  const clock = { film: () => film, position: () => 83.4 };
  chat = new ChatPart(ctx, clock);
  reactions = new ReactionsPart(ctx, clock);
});
afterEach(() => { for (const p of pages) p.chat.dispose(); vi.useRealTimers(); });

describe('chat', () => {
  it('a message sent while the connection is away waits, and goes once', () => {
    const [asha, ben] = [page('1', 'Asha'), page('2', 'Ben')];
    asha.up = false;
    asha.chat.say('are you there');
    expect([texts(asha), texts(ben)]).toEqual([['Asha: are you there (waiting)'], []]);
    ben.chat.say('hello');
    greet(asha);
    expect(texts(ben)).toEqual(['Ben: hello', 'Asha: are you there']);
    expect(texts(asha)).toEqual(texts(ben));
  });

  it('one whose answer was lost is not written twice', () => {
    const [asha, ben] = [page('1', 'Asha'), page('2', 'Ben')];
    losing = true;
    asha.chat.say('one');                                          // never got there
    losing = false;
    const back = asha.up;
    asha.chat.say('two');
    expect([back, texts(asha)]).toEqual([true, ['Asha: two', 'Asha: one (waiting)']]);
    greet(asha);
    greet(asha);
    expect(texts(ben)).toEqual(['Asha: two', 'Asha: one']);
    expect(texts(asha)).toEqual(texts(ben));
  });

  it('counts what was not read: messages from the others only, those missed while away too', () => {
    const [asha, ben] = [page('1', 'Asha'), page('2', 'Ben')];
    const also = page('3', 'Asha', '1');
    chat.say('Ben joined');
    also.chat.say('from my phone');
    ben.chat.say('a');
    expect([asha.chat.unread.get(), asha.popped]).toEqual([1, ['a']]);
    asha.up = false;
    ben.chat.say('b');
    greet(asha);
    expect([asha.chat.unread.get(), asha.popped]).toEqual([2, ['a']]);
    asha.chat.shown(true);
    ben.chat.say('c');
    expect(asha.chat.unread.get()).toBe(0);
    asha.chat.shown(false);
    ben.chat.say('d');
    expect(asha.chat.unread.get()).toBe(1);
  });

  it('whoever comes later has read it all', () => {
    page('1', 'Asha').chat.say('early');
    const late = page('2', 'Ben');
    expect([texts(late), late.chat.unread.get(), late.popped]).toEqual([['Asha: early'], 0, []]);
  });

  it('shows who is typing until they send or stop, and asks for it every 3 seconds at most', () => {
    const [asha, ben] = [page('1', 'Asha'), page('2', 'Ben')];
    const also = page('3', 'Asha', '1');
    const sent = vi.spyOn(chat, 'message');
    asha.chat.typed(); asha.chat.typed();
    expect([sent.mock.calls.length, ben.chat.typing.get(), also.chat.typing.get(), asha.chat.typing.get()]).toEqual([1, ['Asha'], [], []]);
    vi.advanceTimersByTime(3_100);
    asha.chat.typed();
    vi.advanceTimersByTime(3_100);
    expect(ben.chat.typing.get()).toEqual(['Asha']);
    asha.chat.say('done');
    expect(ben.chat.typing.get()).toEqual([]);
    asha.chat.typed();
    vi.advanceTimersByTime(4_600);
    expect(ben.chat.typing.get()).toEqual([]);
  });

  it('a reaction on a message reaches everyone', () => {
    const [asha, ben] = [page('1', 'Asha'), page('2', 'Ben')];
    asha.chat.say('hi');
    ben.chat.react(ben.chat.lines.get()[0]!.id, '❤️');
    expect(asha.chat.lines.get()[0]!.reacts).toEqual([{ emoji: '❤️', who: [{ id: '2', name: 'Ben' }] }]);
  });
});

describe('reactions', () => {
  it('yours shows at once and only once; your other device and the others see it too', () => {
    const [asha, ben, also] = [page('1', 'Asha'), page('2', 'Ben'), page('3', 'Asha', '1')];
    asha.reactions.send('🔥', 2);
    const one = [{ emoji: '🔥', size: 2, from: '1', name: 'Asha' }];
    expect([asha.seen, ben.seen, also.seen]).toEqual([one, one, one]);
    for (const p of pages) expect(p.reactions.marks.get()).toEqual({ film: 'f1', list: [[80, '🔥', 1]] });
  });

  it('one that cannot be sent is let go', () => {
    const asha = page('1', 'Asha');
    asha.up = false;
    asha.reactions.send('🔥');
    expect(asha.seen).toEqual([]);
  });

  it('the marks come with the room, and go with the film', () => {
    page('1', 'Asha').reactions.send('😂');
    expect(page('2', 'Ben').reactions.marks.get()?.list).toEqual([[80, '😂', 1]]);
    film = 'f2';
    expect(page('3', 'Cy').reactions.marks.get()).toBeNull();
    film = null;
    pages[0]!.reactions.send('😂');
    expect(pages[1]!.seen.length).toBe(1);
  });
});
