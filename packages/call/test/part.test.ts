import type { RoomIn } from '@sang/protocol/room';
import { TestRoom, type TestRoomOptions } from '@sang/room/testing';
import { describe, expect, it } from 'vitest';
import { makeCall } from '../src/part.ts';

const join = { t: 'call.join', mic: true, cam: false, video: false } as const;
const offer = (sdp = 'v=0') => ({ k: 'sdp', gen: 1_000, turn: 1, sdp: { type: 'offer', sdp } }) as const;

describe.each([false, true])('the call (the room sleeps in between: %s)', (sleepy) => {
  const night = (options: TestRoomOptions = {}) => {
    const room = new TestRoom({ parts: [makeCall], sleepy, ...options });
    const [asha, ben] = [room.join('asha'), room.join('ben')];
    asha.say(join);
    ben.say(join);
    return { room, asha, ben, seats: (page = ben) => page.last('call.seats')?.seats };
  };

  it('everyone sees who is in it, whoever comes later too', () => {
    const { room, asha, ben, seats } = night();
    const both = [
      { id: asha.id, n: 1, mic: true, cam: false },
      { id: ben.id, n: 2, mic: true, cam: false },
    ];
    expect([seats(), seats(asha), seats(room.join('cy'))]).toEqual([both, both, both]);
    expect(room.errors).toEqual([]);
  });

  it('a short break keeps the seat and the mute, and ends nothing', () => {
    const { room, asha, ben, seats } = night();
    asha.say({ t: 'call.off', id: ben.id, what: 'mic' });
    ben.drop();
    expect(seats(asha)?.[1]).toMatchObject({ away: true, micOffBy: 'asha' });
    room.advance(20_000);
    ben.clear();
    ben.connect();
    expect(seats(asha)?.[1]).toEqual({ id: ben.id, n: 2, mic: false, cam: false, micOffBy: 'asha' });
    expect(seats(ben)).toEqual(seats(asha));
  });

  it('a long one gives the seat up', () => {
    const { room, asha, ben, seats } = night();
    ben.drop();
    room.advance(31_000);
    expect(seats(asha)?.map((s) => s.id)).toEqual([asha.id]);
  });

  it('tells the one it happened to first, then everyone', () => {
    const { asha, ben } = night();
    ben.clear();
    asha.say({ t: 'call.off', id: ben.id, what: 'mic' });
    expect(ben.heard.map((m) => m.t)).toEqual(['call.off', 'call.seats']);
    expect(ben.last('call.off')).toEqual({ t: 'call.off', what: 'mic', by: 'asha' });
  });

  it('passes the setup between two devices, in order, and to nobody else [Q-521, Q-522]', () => {
    const { room, asha, ben } = night();
    const cy = room.join('cy');
    asha.say(
      { t: 'call.signal', to: ben.id, data: offer() },
      { t: 'call.signal', to: ben.id, data: { k: 'want', fps: 6 } },
    );
    cy.say({ t: 'call.signal', to: ben.id, data: offer('from outside') });
    expect(ben.all('call.signal')).toEqual([
      { t: 'call.signal', from: asha.id, data: offer() },
      { t: 'call.signal', from: asha.id, data: { k: 'want', fps: 6 } },
    ]);
    expect(cy.all('call.signal')).toEqual([]);
  });

  it('a voice goes through the room to those who can’t be reached otherwise', () => {
    const { room, asha, ben, seats } = night();
    const cy = room.join('cy');
    const voice = new Uint8Array([0, 7, 1, 2, 3]);
    const say = () => {
      for (const page of [asha, ben, cy]) page.clear();
      asha.sayBytes(voice);
      cy.sayBytes(voice);
      return [asha, ben, cy].map((page) => page.heardBytes);
    };
    expect(say()).toEqual([[], [], []]);
    ben.say({ t: 'call.through', ids: [asha.id, cy.id, ben.id, asha.id] });
    expect(seats()?.[1]).toEqual({ id: ben.id, n: 2, mic: true, cam: false, through: [asha.id] });
    // The speaker's seat number first. Only from someone in the call, to those who asked.
    expect(say()).toEqual([[], [new Uint8Array([0, 0, 0, 1, ...voice])], []]);
    asha.sayBytes(new Uint8Array(501));
    expect(ben.heardBytes).toHaveLength(1);
    // Muted by someone else, whatever their own page goes on sending.
    ben.say({ t: 'call.off', id: asha.id, what: 'mic' });
    expect(say()).toEqual([[], [], []]);
    asha.say({ t: 'call.set', what: 'mic', on: true, own: true });
    expect(say()[1]).toHaveLength(1);
    ben.say({ t: 'call.through', ids: [] });
    expect([say()[1], seats()?.[1]?.through]).toEqual([[], undefined]);
    expect(room.errors).toEqual([]);
  });

  it('the room’s rules hold: how many, and whether at all [Q-122, Q-124, Q-522]', () => {
    const { room, seats } = night({ own: { callMax: 2 } });
    const cy = room.join('cy');
    cy.say(join);
    expect(cy.last('call.full')).toEqual({ t: 'call.full', max: 2 });
    room.configure({ own: { calls: false } });
    expect(seats()).toEqual([]);
    cy.say(join);
    expect(cy.last('call.closed')).toBeTruthy();
  });

  it.each([
    { t: 'call.join' },
    { t: 'call.set', what: 'screen', on: true },
    { t: 'call.off', id: '', what: 'mic' },
    { t: 'call.signal', to: 'id1', data: { ...offer(), sdp: { type: 'rollback', sdp: '' } } },
    { t: 'call.signal', to: 'id1', data: offer('x'.repeat(32_001)) },
    { t: 'call.signal', to: 'id1', data: { k: 'want', fps: 500 } },
    { t: 'call.through', ids: Array.from({ length: 21 }, String) },
  ])('does not take %j', (message) => {
    const { asha, ben } = night();
    ben.clear();
    asha.clear();
    asha.say(message as RoomIn);
    expect([asha.last('room.no')?.code, ben.heard]).toEqual(['bad_message', []]);
  });
});
