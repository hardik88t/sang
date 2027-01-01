import { describe, expect, it } from 'vitest';
import { Pc } from './browser.ts';
import { aRoom, pass } from './people.ts';

const { devices, person } = aRoom();

// A phone changes how it plays everything when a mic opens or closes, and the film falls silent meanwhile.
describe('the film’s sound, while the mic goes on and off', () => {
  const mine = () => devices.made.filter((t) => t.kind === 'audio');
  const sends = () => Pc.made[0]?.lanes[0]?.sending;

  it('one mic is opened, and it closes when they leave; off, it hears nothing and nothing is sent', async () => {
    const asha = person('asha');
    await asha.join();
    const ben = person('ben');
    await ben.join(false);
    const [mic] = mine();
    for (let i = 0; i < 3; i++) {
      expect([mic?.enabled, sends()]).toEqual([true, mic]);
      await asha.call.toggle('mic');
      expect([mic?.enabled, sends(), asha.now().mic, asha.seat()?.mic]).toEqual([false, null, false, false]);
      await asha.call.toggle('mic');
    }
    ben.call.turnOff(asha.id, 'mic');
    await pass();
    expect([mic?.enabled, sends()]).toEqual([false, null]);
    void asha.call.talk(true);
    await pass();
    expect([mic?.enabled, sends(), asha.now().talking]).toEqual([true, mic, true]);
    void asha.call.talk(false);
    await pass();
    expect([mic?.enabled, sends(), mine().length, mic?.stopped]).toEqual([false, null, 1, false]);
    asha.call.leave();
    await pass();
    expect(devices.open('audio')).toEqual([]);
  });

  it('who joins muted has no mic open until they first talk', async () => {
    const asha = person('asha');
    await asha.join(false);
    expect(mine()).toEqual([]);
    await asha.call.toggle('mic');
    await asha.call.toggle('mic');
    expect(mine()).toHaveLength(1);
  });

  it('headphones put in while muted: that mic closes, and the next one is opened for them', async () => {
    const asha = person('asha');
    await asha.join();
    await asha.call.toggle('mic');
    await asha.choose({});
    expect(devices.open('audio')).toHaveLength(1);
    await asha.choose({ headphones: true });
    expect([devices.open('audio'), asha.now()]).toMatchObject([[], { mic: false, busy: false, error: '' }]);
    await asha.call.toggle('mic');
    expect([devices.hearing()[0]?.asked.echoCancellation, mine().length]).toEqual([false, 2]);
  });
});
