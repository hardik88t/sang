import { describe, expect, it } from 'vitest';
import { filmNight, onNow } from './fixture.ts';

const react = (emoji: string, size: 1 | 2 | 3 = 1) => ({ t: 'react.send', emoji, size, key: 'k' }) as const;

describe.each([false, true])('reactions (the room sleeps in between: %s)', (sleepy) => {
  it('reach everyone, their sender too, with the chat off as well [Q-517]', () => {
    const room = filmNight({ sleepy, own: { chat: false } });
    const [asha, ben] = [room.join('asha'), room.join('ben')];
    asha.say(react('🔥', 3));
    const show = {
      t: 'react.show',
      emoji: '🔥',
      size: 3,
      key: 'k',
      from: { account: 'asha', name: 'asha' },
      film: 'f1',
      at: 83,
    };
    expect([asha.last('react.show'), ben.last('react.show')]).toEqual([show, show]);
  });

  it('only one emoji at a time, and no words', () => {
    const asha = filmNight({ sleepy }).join('asha');
    for (const no of ['hi', '🔥🔥', ' ']) asha.say(react(no));
    expect(asha.all('react.show')).toEqual([]);
  });

  it('come in three sizes, and no other [Q-115]', () => {
    const asha = filmNight({ sleepy }).join('asha');
    for (const size of [1, 2, 3, 0, 4, 2.5, '3'] as (1 | 2 | 3)[]) asha.say(react('🔥', size));
    expect(asha.all('react.show').map((m) => m.size)).toEqual([1, 2, 3]);
  });

  it('say how far they had grown, and never more than the most there is', () => {
    const asha = filmNight({ sleepy }).join('asha');
    for (const held of [0.35, 1, 1.01, 40, -0.1, '1'] as number[]) asha.say({ ...react('🔥', 2), held });
    expect(asha.all('react.show').map((m) => [m.size, m.held])).toEqual([
      [2, 0.35],
      [2, 1],
    ]);
  });

  it('leave their marks for whoever comes later, and those go with the film [Q-116, Q-447]', () => {
    const room = filmNight({ sleepy });
    const asha = room.join('asha');
    asha.say(react('🔥'), react('🔥', 2), react('😂'));
    onNow.at = 200;
    asha.say(react('😂'));
    expect(room.join('ben').last('react.marks')?.marks).toEqual({
      film: 'f1',
      list: [
        [80, '🔥', 2],
        [80, '😂', 1],
        [200, '😂', 1],
      ],
    });
    onNow.film = 'f2';
    expect(room.join('cy').last('react.marks')?.marks).toBeNull();
    asha.say(react('👏'));
    expect(room.join('dee').last('react.marks')?.marks).toEqual({ film: 'f2', list: [[200, '👏', 1]] });
  });

  it('with nothing on they show, and leave no mark', () => {
    const room = filmNight({ sleepy });
    onNow.film = null;
    const asha = room.join('asha');
    asha.say(react('🔥'));
    expect([asha.last('react.show')?.film, room.join('ben').last('react.marks')?.marks]).toEqual([null, null]);
  });
});
