import type { TestRoom } from '@sang/room/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { filmNight, onNow } from '../fixture.ts';
import { Page } from './network.ts';

let room: TestRoom;
let asha: Page;
let ben: Page;
/** Lets the page hear that something it had to deliver has arrived. */
const settled = () => Promise.resolve();

beforeEach(() => {
  room = filmNight({ sleepy: true });
  asha = new Page(room, 'asha');
  ben = new Page(room, 'ben');
});

describe('the chat', () => {
  it('a message sent while the connection is away waits, and goes once', async () => {
    asha.line.out();
    asha.chat.say('are you there');
    expect([asha.texts, ben.texts]).toEqual([['asha: are you there (waiting)'], []]);
    ben.chat.say('hello');
    asha.line.back();
    await settled();
    expect(ben.texts).toEqual(['ben: hello', 'asha: are you there']);
    expect(asha.texts).toEqual(ben.texts);
  });

  it('one whose answer was lost is not written twice', async () => {
    asha.line.losing = true;
    asha.chat.say('one');
    asha.line.losing = false;
    asha.chat.say('two');
    expect(asha.texts).toEqual(['asha: two', 'asha: one (waiting)']);
    for (let i = 0; i < 2; i++) {
      asha.line.out();
      asha.line.back();
      await settled();
    }
    expect(ben.texts).toEqual(['asha: two', 'asha: one']);
    expect(asha.texts).toEqual(ben.texts);
  });

  it('gives up after a minute, and tries again when asked', async () => {
    asha.line.out();
    asha.chat.say('hello?');
    room.advance(65_000);
    asha.line.back();
    await settled();
    expect([asha.texts, ben.texts]).toEqual([['asha: hello? (failed)'], []]);
    asha.chat.again(asha.chat.lines.get().at(-1)?.key ?? '');
    await settled();
    expect([asha.texts, ben.texts]).toEqual([['asha: hello?'], ['asha: hello?']]);
  });

  it('counts what was not read: messages from the others only, those missed while away too', () => {
    const phone = new Page(room, 'asha', 'phone');
    phone.chat.say('from my phone');
    new Page(room, 'cy');
    ben.chat.say('a');
    expect([asha.chat.unread.get(), asha.popped]).toEqual([1, ['a']]);
    asha.line.out();
    ben.chat.say('b');
    asha.line.back();
    expect([asha.chat.unread.get(), asha.popped]).toEqual([2, ['a']]);
    asha.chat.shown(true);
    ben.chat.say('c');
    expect(asha.chat.unread.get()).toBe(0);
    asha.chat.shown(false);
    ben.chat.say('d');
    expect(asha.chat.unread.get()).toBe(1);
  });

  it('whoever comes later has read it all', () => {
    asha.chat.say('early');
    const late = new Page(room, 'cy');
    expect([late.texts, late.chat.unread.get(), late.popped]).toEqual([['asha: early'], 0, []]);
  });

  it('shows who is typing until they send or stop, and says so every 3 seconds at most', () => {
    const phone = new Page(room, 'asha', 'phone');
    asha.chat.typed();
    expect([ben, phone, asha].map((p) => p.chat.typing.get())).toEqual([['asha'], [], []]);
    room.advance(2_000);
    asha.chat.typed(); // too soon to say again
    room.advance(2_600);
    expect(ben.chat.typing.get()).toEqual([]);
    asha.chat.typed();
    expect(ben.chat.typing.get()).toEqual(['asha']);
    asha.chat.say('done');
    expect(ben.chat.typing.get()).toEqual([]);
  });

  it('a reaction on a message reaches everyone', () => {
    asha.chat.say('hi');
    ben.chat.react(ben.chat.lines.get().at(-1)?.id ?? '', '❤️');
    expect(asha.chat.lines.get().at(-1)?.reacts).toEqual([{ emoji: '❤️', who: [{ account: 'ben', name: 'ben' }] }]);
  });
});

describe('reactions', () => {
  it('yours shows at once and only once; your other device and the others see it too', () => {
    const phone = new Page(room, 'asha', 'phone');
    asha.reactions.send('🔥', { size: 2, held: 0.4 });
    const one = [{ emoji: '🔥', size: 2, held: 0.4, from: 'asha', name: 'asha' }];
    expect([asha.seen, ben.seen, phone.seen]).toEqual([one, one, one]);
    for (const p of [asha, ben, phone]) expect(p.reactions.marks.get()).toEqual({ film: 'f1', list: [[80, '🔥', 1]] });
  });

  it('one that cannot be sent is let go', () => {
    asha.line.out();
    asha.reactions.send('🔥');
    asha.line.back();
    expect([asha.seen, ben.seen]).toEqual([[], []]);
  });

  it('the marks come with the room, and go with the film', () => {
    asha.reactions.send('😂');
    expect(new Page(room, 'cy').reactions.marks.get()?.list).toEqual([[80, '😂', 1]]);
    onNow.film = 'f2';
    expect(new Page(room, 'dee').reactions.marks.get()).toBeNull();
  });
});
