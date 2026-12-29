import { beforeEach, describe, expect, it } from 'vitest';
import { ChatPart, ReactionsPart } from '../src/part';
import { clockText, toggleReact } from '../src/part/chat';
import type { Member } from '../src/part/host';
import type { MomentsToPage } from '../src/wire';

const person = (id: string, name: string, account = id): Member => ({ id, account, name, companion: false, here: true });
const asha = person('m1', 'Asha', 'a');
const ben = person('m2', 'Ben', 'b');

let sent: [unknown, MomentsToPage][];
let film: string | null;
let position: number;
let rules: { chat: boolean };
let changes: number;
const make = <P>(Part: new (ctx: never, clock: never) => P): P => new Part({
  now: () => 5_000, members: () => [asha, ben], changed: () => { changes++; }, rules,
  send: (to: unknown, msg: MomentsToPage) => sent.push([to, msg]),
} as never, { film: () => film, position: () => position } as never);
beforeEach(() => { sent = []; film = 'f1'; position = 83.4; rules = { chat: true }; changes = 0; });
const lines = (chat: ChatPart) => chat.snapshot().lines;

describe('chat', () => {
  it('passes a line on to everyone and gives it to whoever comes later', () => {
    const chat = make(ChatPart);
    chat.message(asha, { t: 'chat.say', cid: 'x', text: '  hello\nthere ' });
    chat.say('Ben joined');
    const line = { id: '1', at: 5_000, from: { id: 'a', name: 'Asha' }, cid: 'x', text: 'hello\nthere' };
    expect(sent[0]).toEqual(['all', { t: 'chat.line', line }]);
    expect(chat.greet()).toEqual([{ t: 'chat.all', lines: [line, { id: '2', at: 5_000, text: 'Ben joined' }] }]);
    expect(changes).toBe(2);
  });

  it('one that is sent again after a lost connection stays one line', () => {
    const chat = make(ChatPart);
    chat.message(asha, { t: 'chat.say', cid: 'x', text: 'hi' });
    chat.message(asha, { t: 'chat.say', cid: 'x', text: 'hi' });
    chat.message(ben, { t: 'chat.say', cid: 'x', text: 'hi' });
    expect(lines(chat).map((l) => l.from?.name)).toEqual(['Asha', 'Ben']);
    expect(sent[1]).toEqual(['m1', { t: 'chat.line', line: lines(chat)[0] }]);
  });

  it('"." is this moment of the film, and only with a film on', () => {
    const chat = make(ChatPart);
    for (const text of ['.', '. look at that', '.5', '...']) chat.message(asha, { t: 'chat.say', cid: text, text });
    film = null;
    chat.message(asha, { t: 'chat.say', cid: 'last', text: '.' });
    expect(lines(chat).map((l) => [l.text, l.film])).toEqual([['1:23', 'f1'], ['1:23 look at that', 'f1'], ['.5', undefined], ['...', undefined], ['.', undefined]]);
    expect(clockText(3_683)).toBe('1:01:23');
  });

  it('keeps the last 200 lines, and 1,000 characters of each', () => {
    const chat = make(ChatPart);
    for (let i = 0; i < 205; i++) chat.message(asha, { t: 'chat.say', cid: `${i}`, text: `${i} `.padEnd(1_200, 'x') });
    expect([lines(chat).length, lines(chat)[0]!.id, lines(chat)[0]!.text.length]).toEqual([200, '6', 1_000]);
    const woken = make(ChatPart);
    woken.restore(structuredClone(chat.snapshot()));
    woken.say('awake');
    expect(lines(woken).at(-1)!.id).toBe('206');
  });

  it('turned off, nothing gets through and the sender hears why', () => {
    rules.chat = false;
    const chat = make(ChatPart);
    chat.message(asha, { t: 'chat.say', cid: 'x', text: 'hi' });
    chat.message(asha, { t: 'chat.typing' });
    expect(sent).toEqual([['m1', { t: 'chat.off' }]]);
    chat.say('Chat is off in this room now');
    expect(lines(chat)).toHaveLength(1);
  });

  it('typing goes to the others', () => {
    make(ChatPart).message(asha, { t: 'chat.typing' });
    expect(sent).toEqual([[{ except: 'm1' }, { t: 'chat.typing', from: { id: 'a', name: 'Asha' } }]]);
  });

  it('one reaction each on a message, by person, and never on the room’s own lines', () => {
    const chat = make(ChatPart);
    chat.message(asha, { t: 'chat.say', cid: 'x', text: 'hi' });
    chat.say('Ben joined');
    const react = (who: Member, emoji: string, id = '1') => { chat.message(who, { t: 'chat.react', id, emoji }); return lines(chat)[0]!.reacts?.map((r) => `${r.emoji}${r.who.map((w) => w.name).join('+')}`); };
    expect(react(asha, '😂')).toEqual(['😂Asha']);
    expect(react(ben, '😂')).toEqual(['😂Asha+Ben']);
    expect(react(person('m9', 'Ben', 'b'), '🔥')).toEqual(['😂Asha', '🔥Ben']);        // from Ben's other device
    expect(react(ben, '🔥')).toEqual(['😂Asha']);
    expect(react(ben, 'words')).toEqual(['😂Asha']);
    react(ben, '😂', '2');
    expect(lines(chat)[1]!.reacts).toBeUndefined();
    const crowd = Array.from({ length: 25 }, (_, i) => ({ id: `${i}`, name: `${i}` }));
    expect(crowd.reduce((r, who) => toggleReact(r, who, '😂'), [] as ReturnType<typeof toggleReact>)[0]!.who).toHaveLength(20);
  });
});

describe('reactions', () => {
  it('go to everyone, the sender too, and leave a mark on the film', () => {
    const part = make(ReactionsPart);
    part.message(asha, { t: 'react.send', emoji: '😂', size: 3, nonce: 'n' });
    expect(sent).toEqual([['all', { t: 'react.show', emoji: '😂', size: 3, from: { id: 'a', name: 'Asha' }, nonce: 'n', film: 'f1', at: 83 }]]);
    expect(part.greet()).toEqual([{ t: 'react.marks', marks: { film: 'f1', list: [[80, '😂', 1]] } }]);
    film = 'f2';
    expect(part.greet()).toEqual([{ t: 'react.marks', marks: null }]);
  });

  it('work with the chat off and no film, and are one emoji', () => {
    rules.chat = false;
    film = null;
    const part = make(ReactionsPart);
    part.message(asha, { t: 'react.send', emoji: 'hello', size: 1, nonce: 'n' });
    expect(sent).toEqual([]);
    part.message(asha, { t: 'react.send', emoji: '🔥', size: 1, nonce: 'n' });
    expect(sent[0]![1]).toMatchObject({ film: null, at: 0 });
    expect(part.snapshot()).toBe(null);
  });
});
