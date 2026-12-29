import type { ChatLine } from '@sang/protocol/room';
import type { TestPage } from '@sang/room/testing';
import { describe, expect, it } from 'vitest';
import { clockText } from '../src/clock.ts';
import { toggleReact } from '../src/part/index.ts';
import { filmNight, onNow } from './fixture.ts';

const said = (page: TestPage) => page.all('chat.line').map((m) => m.line);
const texts = (page: TestPage) => said(page).map((l) => l.text);
const history = (page: TestPage): ChatLine[] => page.last('chat.all')?.lines ?? [];
let keys = 0;
const write = (page: TestPage, text: string, key = `k${++keys}`) => page.say({ t: 'chat.say', key, text });

describe.each([false, true])('chat (the room sleeps in between: %s)', (sleepy) => {
  it('passes a line on to everyone, and gives it to whoever comes later [Q-517]', () => {
    const room = filmNight({ sleepy });
    const [asha, ben] = [room.join('asha'), room.join('ben')];
    asha.clear();
    write(asha, '  hello\nthere ', 'x');
    const line = said(asha)[0];
    expect(line).toMatchObject({ from: { account: 'asha', name: 'asha' }, key: 'x', text: 'hello\nthere' });
    expect(said(ben).at(-1)).toEqual(line);
    expect(history(room.join('cy')).at(-2)).toEqual(line);
    write(asha, '   ');
    expect(said(asha).filter((l) => l.from)).toHaveLength(1);
    expect(room.errors).toEqual([]);
  });

  it('one that is sent again after a lost connection stays one line', () => {
    const room = filmNight({ sleepy });
    const [asha, ben] = [room.join('asha'), room.join('ben')];
    for (const page of [asha, asha, ben]) write(page, 'hi', 'same');
    expect(said(ben).flatMap((l) => l.from?.name ?? [])).toEqual(['asha', 'ben']);
  });

  it('"." is this moment of the film, and only with a film on [Q-120]', () => {
    const room = filmNight({ sleepy });
    const asha = room.join('asha');
    asha.clear();
    for (const text of ['.', '. look at that', '.5', '...']) write(asha, text);
    onNow.film = null;
    write(asha, '.');
    expect(said(asha).map((l) => [l.text, l.film])).toEqual([
      ['1:23', 'f1'],
      ['1:23 look at that', 'f1'],
      ['.5', undefined],
      ['...', undefined],
      ['.', undefined],
    ]);
  });

  it('keeps the last 200 lines, and counts on', () => {
    const room = filmNight({ sleepy });
    const asha = room.join('asha');
    for (let i = 1; i < 205; i++) {
      write(asha, `line ${i}`);
      room.advance(100);
    }
    const lines = history(room.join('ben'));
    expect([lines.length, lines[0]?.text, lines[0]?.id, lines.at(-1)?.id]).toEqual([200, 'line 6', '7', '206']);
  });

  it('a page can’t send more than 1,000 letters at once', () => {
    const asha = filmNight({ sleepy }).join('asha');
    asha.clear();
    write(asha, 'x'.repeat(1_001));
    expect([texts(asha), asha.last('room.no')?.code]).toEqual([[], 'bad_message']);
  });

  it('one reaction each on a line, the same one again takes it back [Q-118]', () => {
    const room = filmNight({ sleepy });
    const [asha, ben, phone] = [room.join('asha'), room.join('ben'), room.join('asha')];
    write(asha, 'hi');
    const id = said(asha).at(-1)?.id ?? '';
    const now = () => ben.last('chat.reacts')?.reacts.map((r) => [r.emoji, r.who.map((w) => w.name)]);
    ben.say({ t: 'chat.react', id, emoji: '❤️' });
    asha.say({ t: 'chat.react', id, emoji: '❤️' });
    expect(now()).toEqual([['❤️', ['ben', 'asha']]]);
    phone.say({ t: 'chat.react', id, emoji: '😂' });
    expect(now()).toEqual([
      ['❤️', ['ben']],
      ['😂', ['asha']],
    ]);
    ben.say({ t: 'chat.react', id, emoji: '❤️' });
    expect(now()).toEqual([['😂', ['asha']]]);
    expect(history(room.join('cy')).at(-2)?.reacts).toEqual([
      { emoji: '😂', who: [{ account: 'asha', name: 'asha' }] },
    ]);
  });

  it('no words as a reaction, and none on the room’s own lines', () => {
    const asha = filmNight({ sleepy }).join('asha');
    const joined = said(asha).at(-1) ?? history(asha).at(-1);
    asha.say({ t: 'chat.react', id: joined?.id ?? '', emoji: '❤️' });
    write(asha, 'hi');
    asha.say({ t: 'chat.react', id: said(asha).at(-1)?.id ?? '', emoji: 'no' });
    expect(asha.all('chat.reacts')).toEqual([]);
  });

  it('tells the others who is typing [Q-119]', () => {
    const room = filmNight({ sleepy });
    const [asha, ben] = [room.join('asha'), room.join('ben')];
    asha.say({ t: 'chat.typing' });
    expect([asha.all('chat.typing'), ben.last('chat.typing')?.from.name]).toEqual([[], 'asha']);
  });

  it('turned off: nothing gets in, and the page hears why [Q-119, Q-122]', () => {
    const room = filmNight({ sleepy, own: { chat: false } });
    const [asha, ben] = [room.join('asha'), room.join('ben')];
    ben.clear();
    write(asha, 'hi');
    asha.say({ t: 'chat.typing' });
    expect(asha.all('room.no').map((m) => m.code)).toEqual(['off']);
    expect(ben.heard).toEqual([]);
    room.configure({ own: {} });
    write(asha, 'hi');
    expect(texts(ben)).toEqual(['hi']);
  });
});

describe.each([false, true])('who comes and goes (the room sleeps in between: %s)', (sleepy) => {
  it('people, not their devices, and no word about a short break', () => {
    const room = filmNight({ sleepy });
    const ben = room.join('ben');
    ben.clear();
    const asha = room.join('asha');
    const phone = room.join('asha', { device: 'phone' });
    asha.drop();
    room.advance(20_000);
    asha.connect();
    phone.leave();
    expect(texts(ben)).toEqual(['asha joined']);
    asha.drop();
    room.advance(31_000);
    expect(texts(ben)).toEqual(['asha joined', 'asha left']);
    expect(said(ben).map((line) => line.moved)).toEqual([
      { name: 'asha', in: true },
      { name: 'asha', in: false },
    ]);
  });

  it('says in the same line what became of the call', () => {
    const room = filmNight({ sleepy });
    const [ben, asha, cy] = [room.join('ben'), room.join('asha'), room.join('cy')];
    const phone = room.join('asha', { device: 'phone' });
    for (const page of [asha, cy, phone]) page.say({ t: 'call.join', mic: true, cam: false, video: false });
    ben.clear();
    phone.leave();
    asha.leave();
    cy.leave();
    expect(texts(ben)).toEqual(['asha left the call', 'asha left (and the call)', 'cy left, which ended the call']);
    expect(room.errors).toEqual([]);
  });

  it('says that someone was removed', () => {
    const room = filmNight({ sleepy });
    const ben = room.join('ben');
    room.join('asha');
    room.step((core) => core.kick('asha', 1_000));
    expect(texts(ben).at(-1)).toBe('asha was removed from the room');
  });
});

it('a line keeps 20 kinds of reaction, and 20 people on each', () => {
  const who = (n: number) => ({ account: `p${n}`, name: `P${n}` });
  const emojis = Array.from({ length: 25 }, (_, i) => String.fromCodePoint(0x1f600 + i));
  const kinds = emojis.reduce<ReturnType<typeof toggleReact>>((reacts, e, i) => toggleReact(reacts, who(i), e), []);
  expect([kinds.length, kinds[0]?.emoji]).toEqual([20, emojis[5]]);
  const crowd = emojis.reduce<ReturnType<typeof toggleReact>>((reacts, _, i) => toggleReact(reacts, who(i), '🔥'), []);
  expect([crowd.length, crowd[0]?.who.length]).toEqual([1, 20]);
});

it('writes a moment as people do', () => {
  expect([0, 9.9, 83, 3_683, -4].map(clockText)).toEqual(['0:00', '0:09', '1:23', '1:01:23', '0:00']);
});
