import { TestRoom } from '@sang/room/testing';
import { TestLine } from '@sang/room-client/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCall } from '../../src/part.ts';
import { CallSession, type SoundChoices, type Switches } from '../../src/web/index.ts';
import { aBrowser, type Devices, Pc, type Track } from './browser.ts';

// Two people on a real room. What a mic hears and whether two devices find each other is up to the test.
let room: TestRoom;
let devices: Devices;
let lines: TestLine[];

beforeEach(() => {
  devices = aBrowser();
  room = new TestRoom({ parts: [makeCall], sleepy: true });
  lines = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  expect(room.errors).toEqual([]);
});

/** Lets everything that is waiting for a promise, or for `ms`, go on. */
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function person(name: string) {
  const line = new TestLine(room, name);
  lines.push(line);
  const sound: SoundChoices = { noise: 'original', headphones: false, ownMic: false };
  const left: Switches[] = [];
  const told: string[] = [];
  const call = new CallSession(line.client, {
    sound: () => sound,
    iceServers: () => [],
    onSwitched: (how) => left.push(how),
    onTurnedOff: (what, by) => told.push(`${what} by ${by}`),
  });
  line.join();
  return {
    line,
    call,
    left,
    told,
    get id() {
      return line.client.me.get() ?? '';
    },
    now: () => call.self.get(),
    /** How the room has it. */
    seat: () => call.seats.get().find((s) => s.id === line.client.me.get()),
    join: async (mic = true, cam = false) => {
      void call.join({ mic, cam });
      await pass();
    },
    choose: async (choices: Partial<SoundChoices>) => {
      Object.assign(sound, choices);
      call.soundChanged();
      await pass();
    },
  };
}
type Person = ReturnType<typeof person>;

async function two(mic = true, cam = false): Promise<[Person, Person]> {
  const both: [Person, Person] = [person('asha'), person('ben')];
  for (const one of both) await one.join(mic, cam);
  return both;
}

describe('in the call until they leave', () => {
  it('mic and camera go on and off by themselves, and with both off they stay in [Q-300]', async () => {
    const [asha, ben] = await two();
    await asha.call.toggle('cam');
    expect(ben.call.others.get()[0]).toMatchObject({ mic: true, cam: true });
    await asha.call.toggle('mic');
    await asha.call.toggle('cam');
    expect([asha.now(), ben.call.others.get()[0]]).toMatchObject([
      { inCall: true, mic: false, cam: false },
      { mic: false, cam: false },
    ]);
    expect(devices.open('audio')).toHaveLength(1); // Ben's
    asha.call.leave();
    await pass();
    expect([asha.now().inCall, ben.call.others.get()]).toEqual([false, []]);
  });

  it('with the camera only: no sound is taken or sent [Q-301]', async () => {
    const [asha] = await two(false, true);
    expect([asha.now(), asha.seat()]).toMatchObject([
      { mic: false, cam: true },
      { mic: false, cam: true },
    ]);
    expect(devices.made.map((t) => t.kind)).toEqual(['video', 'video']);
    expect(Pc.made[0]?.lanes.map((lane) => lane.sending)).toEqual([null, devices.made[0]]);
  });

  it('with both off, there is still a way to hear and see the others [Q-302]', async () => {
    const [asha] = await two(false, false);
    expect([asha.now(), devices.made]).toMatchObject([{ inCall: true, mic: false, cam: false, busy: false }, []]);
    expect(Pc.made[0]?.lanes.map((lane) => [lane.receiver.track.kind, lane.direction])).toEqual([
      ['audio', 'recvonly'],
      ['video', 'recvonly'],
    ]);
  });

  it('a mic that can’t be had: in the call without it, saying so [Q-303]', async () => {
    devices.refuses = 'NotAllowedError';
    const [asha, ben] = await two();
    expect(asha.now()).toMatchObject({
      inCall: true,
      mic: false,
      error: 'Microphone blocked in browser site settings',
    });
    expect(ben.call.others.get()[0]?.mic).toBe(false);
    devices.refuses = null;
    await asha.call.toggle('mic');
    expect([asha.now().error, ben.call.others.get()[0]?.mic]).toEqual(['', true]);
  });

  it('leaving while the browser still asks for the mic: nothing stays open [Q-304]', async () => {
    devices.wait();
    const asha = person('asha');
    await asha.join();
    expect(asha.now()).toMatchObject({ inCall: true, busy: true, mic: false });
    asha.call.leave();
    devices.answer();
    await pass();
    expect([asha.now().inCall, asha.call.seats.get(), devices.open('audio')]).toEqual([false, [], []]);
    expect(devices.made).toHaveLength(1);
  });

  it('a press on a mic that is still opening means on, as it shows off', async () => {
    devices.wait();
    const asha = person('asha');
    await asha.join();
    expect(asha.now()).toMatchObject({ busy: true, mic: false });
    const pressed = asha.call.toggle('mic');
    devices.answer();
    await pressed;
    expect([asha.now().mic, devices.made.length]).toEqual([true, 1]);
  });

  it.each([
    ['cam', 'mic'],
    ['mic', 'cam'],
  ] as const)('a press on the %s while the %s is still opening: on for the others and for you', async (what, first) => {
    devices.wait();
    const [asha, ben] = [person('asha'), person('ben')];
    await ben.join(false);
    await asha.join(first === 'mic', first === 'cam');
    const pressed = asha.call.toggle(what);
    devices.answer();
    await pressed;
    await pass();
    expect([asha.now(), ben.call.others.get()[0]]).toMatchObject([
      { mic: true, cam: true, busy: false },
      { mic: true, cam: true },
    ]);
  });

  it('says how they left their mic and camera, and being muted isn’t it [Q-305]', async () => {
    const [asha, ben] = await two();
    await asha.call.toggle('cam');
    ben.call.turnOff(asha.id, 'mic');
    await pass();
    await asha.call.toggle('cam');
    await asha.call.toggle('mic');
    await asha.call.toggle('mic');
    expect(asha.left).toEqual([
      { mic: true, cam: true },
      { mic: true, cam: false },
      { mic: true, cam: false },
      { mic: false, cam: false },
    ]);
  });
});

describe('turning someone off for everyone', () => {
  it('asks the room, and changes nothing here by itself [Q-306]', async () => {
    const [asha, ben] = await two();
    asha.line.losing = true;
    asha.call.turnOff(ben.id, 'mic');
    expect(asha.call.others.get()[0]).toMatchObject({ mic: true });
    asha.line.losing = false;
    asha.call.turnOff(ben.id, 'mic');
    await pass();
    expect(asha.call.others.get()[0]).toMatchObject({ mic: false, micOffBy: 'asha' });
  });

  it.each(['mic', 'cam'] as const)(
    'their %s closes, they stay, and only their own press ends it [Q-307, Q-309]',
    async (what) => {
      const [asha, ben] = await two(true, true);
      asha.call.turnOff(ben.id, what);
      await pass();
      const kind = what === 'mic' ? 'audio' : 'video';
      expect(devices.open(kind)).toHaveLength(1);
      const off = { inCall: true, [what]: false, [`${what}OffBy`]: 'asha' };
      expect([ben.now(), ben.told]).toMatchObject([off, [`${what} by asha`]]);
      // Nor does a break in their connection, or pressing the other one.
      ben.line.out();
      ben.line.back();
      await ben.call.toggle(what === 'mic' ? 'cam' : 'mic');
      expect([ben.now(), ben.told.length]).toMatchObject([off, 1]);
      await ben.call.toggle(what);
      expect(asha.call.others.get()[0]?.[what]).toBe(true);
      expect(ben.now()).toMatchObject({ [what]: true, [`${what}OffBy`]: null });
    },
  );

  it('someone whose mic is off never shows as talking [Q-308]', async () => {
    const [asha, ben] = await two();
    const voice = Pc.made[0]?.lanes[0];
    if (!voice) throw new Error('No voice');
    voice.loud = 0.3;
    await pass(200);
    expect([...asha.call.speaking.get()]).toEqual([ben.id]);
    asha.call.turnOff(ben.id, 'mic');
    await pass(200);
    expect([...asha.call.speaking.get()]).toEqual([]);
  });
});

describe('hold to talk', () => {
  it('is on while held and off after, and not how they left their mic [Q-310]', async () => {
    const [asha, ben] = await two(false);
    void asha.call.talk(true);
    await pass();
    expect([asha.now(), ben.call.others.get()[0]]).toMatchObject([{ mic: true, talking: true }, { mic: true }]);
    void asha.call.talk(false);
    await pass();
    expect([asha.now(), ben.call.others.get()[0]]).toMatchObject([{ mic: false, talking: false }, { mic: false }]);
    expect([asha.left, devices.open('audio')]).toEqual([[], []]);
  });

  it('let go before the mic was there: nothing goes out [Q-311]', async () => {
    const [asha, ben] = await two(false);
    devices.wait();
    void asha.call.talk(true);
    await pass();
    void asha.call.talk(false);
    devices.answer();
    await pass();
    expect([asha.now(), ben.call.others.get()[0]]).toMatchObject([{ mic: false, talking: false }, { mic: false }]);
    expect(devices.open('audio')).toEqual([]);
  });

  it('does nothing with the mic already on, or outside the call [Q-312]', async () => {
    const [asha] = await two();
    await asha.call.talk(true);
    await asha.call.talk(false);
    expect(asha.now()).toMatchObject({ mic: true, talking: false });
    asha.call.leave();
    await asha.call.talk(true);
    await pass();
    expect([asha.now().mic, devices.open('audio').length]).toEqual([false, 1]);
  });

  it('muted by someone while holding: off at once, and letting go is quiet [Q-313]', async () => {
    const [asha, ben] = await two(false);
    void asha.call.talk(true);
    await pass();
    ben.call.turnOff(asha.id, 'mic');
    await pass();
    expect(asha.now()).toMatchObject({ mic: false, talking: false, micOffBy: 'ben' });
    void asha.call.talk(false);
    await pass();
    expect(asha.now()).toMatchObject({ mic: false, micOffBy: 'ben', error: '' });
  });
});

describe('the sound settings during a call', () => {
  const effects = (track?: Track) => [track?.asked.echoCancellation, track?.asked.noiseSuppression];

  it('an open mic takes them on at once, and nobody is told anything [Q-314]', async () => {
    const [asha, ben] = await two();
    const heard: boolean[] = [];
    ben.call.others.subscribe(() => heard.push(ben.call.others.get()[0]?.mic ?? false));
    await asha.choose({ headphones: true });
    const mics = devices.open('audio');
    expect([mics.length, effects(mics.at(-1)), asha.now()]).toMatchObject([2, [false, false], { mic: true }]);
    expect(heard).not.toContain(false);
    expect(Pc.made[0]?.lanes[0]?.sending).toBe(mics.at(-1));
  });

  it('a muted mic stays muted, and has them when it’s next on [Q-315]', async () => {
    const [asha] = await two(false);
    await asha.choose({ headphones: true });
    expect(devices.made).toEqual([]);
    await asha.call.toggle('mic');
    expect(effects(devices.made[0])).toEqual([false, false]);
  });

  it('muted by someone while it changes: it stays off [Q-316]', async () => {
    const [asha, ben] = await two();
    devices.wait();
    await asha.choose({ headphones: true });
    ben.call.turnOff(asha.id, 'mic');
    devices.answer();
    await pass();
    expect([asha.now(), devices.open('audio').length]).toMatchObject([{ mic: false, micOffBy: 'ben' }, 1]);
  });

  it('a mic that won’t open again is off, and the others are told [Q-317]', async () => {
    const [asha, ben] = await two();
    devices.refuses = 'NotFoundError';
    await asha.choose({ headphones: true });
    expect([asha.now(), ben.call.others.get()[0]]).toMatchObject([
      { inCall: true, mic: false, error: 'No microphone found' },
      { mic: false },
    ]);
  });

  it('without Sang’s own noise cancelling, uses the browser’s and keeps the mic [Q-319]', async () => {
    const asha = person('asha');
    await asha.join(false);
    await asha.choose({ noise: 'clear' }); // no sound workshop in this browser
    await asha.call.toggle('mic');
    expect([asha.now().mic, effects(devices.made[0])]).toEqual([true, [true, true]]);
  });
});

describe('a device too busy for the film', () => {
  const wants = (one: Person) => {
    const asked: (number | null)[] = [];
    one.line.client.on('call.signal', ({ data }) => data.k === 'want' && asked.push(data.fps));
    return asked;
  };

  it('asks for fewer pictures a second, two steps at most, and tells newcomers [Q-320]', async () => {
    const [asha, ben] = await two(true, true);
    const ofBen = wants(ben);
    for (let i = 0; i < 4; i++) asha.call.ease();
    await pass();
    expect(ofBen).toEqual([6, 3]);
    expect(devices.open('video')[0]?.asked.frameRate).toEqual({ ideal: 3, max: 3 });
    const cy = person('cy');
    const ofCy = wants(cy);
    await cy.join();
    expect(ofCy).toEqual([3]);
  });

  it('asks for a kind of picture its browser decodes at less cost, and tells newcomers', async () => {
    const [asha, ben] = await two(true, true);
    const kinds = (one: Person) => {
      const asked: unknown[] = [];
      one.line.client.on('call.signal', ({ data }) => data.k === 'want' && asked.push(data.vp9));
      return asked;
    };
    const ofBen = kinds(ben);
    asha.call.costly(true);
    asha.call.costly(true);
    await pass();
    expect(ofBen).toEqual([true]);
    const cy = person('cy');
    const ofCy = kinds(cy);
    await cy.join();
    expect(ofCy).toEqual([true]);
  });

  it('does nothing in a call without pictures [Q-321]', async () => {
    const [asha, ben] = await two();
    const ofBen = wants(ben);
    asha.call.ease();
    await pass();
    expect(ofBen).toEqual([]);
  });
});
