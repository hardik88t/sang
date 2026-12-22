// Turning off someone's mic or camera in a call: anyone in it may, for everyone;
// only that person turns their own back on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoomEngine, makeRoom } from '../room.js';

function call({ settings = {} } = {}) {
  let nextId = 1;
  const site = { maxPeople: 8, callMax: 6, ...settings };
  const engine = createRoomEngine({
    send: (c, m) => c.got.push(m), close: () => {}, settings: () => site,
    media: () => null, title: () => '', canSelect: () => true,
  });
  const room = makeRoom({ id: 'r', name: 'R' });
  const enter = (name, media = { cam: false, mic: true }) => {
    const c = { got: [], me: { id: nextId++, address: name } };
    c.say = (m) => engine.handle(room, c, c.me, m);
    c.mic = () => c.me.call;
    c.heard = (type) => c.got.filter((m) => m.type === type);
    engine.connect(room, c, c.me);
    c.say({ type: 'hello', name, clientId: name });
    if (media) c.say({ type: 'call', on: true, ...media });
    return c;
  };
  return { room, enter, site };
}
const seen = (c, who) => c.heard('state').at(-1).users.find((u) => u.id === who.me.id).call;

test('anyone in the call mutes someone, for everyone, and that person is told', () => {
  const { enter } = call();
  const [asha, ben, cara] = ['asha', 'ben', 'cara'].map((n) => enter(n));
  ben.say({ type: 'call-mute', id: cara.me.id });
  for (const c of [asha, ben, cara]) assert.deepEqual(seen(c, cara), { cam: false, mic: false, muted: true });
  assert.deepEqual(cara.heard('call-muted'), [{ type: 'call-muted', by: 'ben' }]);
  assert.equal(asha.heard('call-muted').length + ben.heard('call-muted').length, 0);
  assert.deepEqual(seen(asha, ben), { cam: false, mic: true });
});

test('nobody turns another person’s mic on; their own press does', () => {
  const { enter } = call();
  const [asha, ben] = ['asha', 'ben'].map((n) => enter(n));
  asha.say({ type: 'call-mute', id: ben.me.id });
  asha.say({ type: 'call-mute', id: ben.me.id, on: false });
  asha.say({ type: 'call-mute', id: ben.me.id });
  assert.equal(ben.mic().mic, false);
  assert.equal(ben.heard('call-muted').length, 1, 'told once');
  // A camera turned on, or a message that crossed with the mute, doesn't undo it.
  ben.say({ type: 'call', on: true, cam: true, mic: true });
  assert.deepEqual(seen(asha, ben), { cam: true, mic: false, muted: true });
  ben.say({ type: 'call', on: true, cam: true, mic: true, unmute: true });
  assert.deepEqual(seen(asha, ben), { cam: true, mic: true });
});

test('only from inside the call, only someone in it, and not yourself', () => {
  const { enter, site } = call();
  const [asha, ben] = ['asha', 'ben'].map((n) => enter(n));
  const cara = enter('cara', null);
  cara.say({ type: 'call-mute', id: asha.me.id });
  asha.say({ type: 'call-mute', id: asha.me.id });
  asha.say({ type: 'call-mute', id: cara.me.id });
  asha.say({ type: 'call-mute', id: 99 });
  asha.say({ type: 'call-mute' });
  assert.deepEqual([asha.mic().mic, ben.mic().mic, cara.me.call], [true, true, null]);
  site.videoCalls = false;
  ben.say({ type: 'call-mute', id: asha.me.id });
  assert.equal(asha.mic().mic, true);
});

test('the same for a camera: off for everyone, back only by their own press', () => {
  const { enter, site } = call();
  const [asha, ben] = ['asha', 'ben'].map((n) => enter(n, { cam: true, mic: true }));
  const cara = enter('cara', null);
  cara.say({ type: 'call-cam-off', id: ben.me.id });
  ben.say({ type: 'call-cam-off', id: ben.me.id });
  assert.equal(ben.mic().cam, true, 'not from outside, and not your own this way');
  asha.say({ type: 'call-cam-off', id: ben.me.id });
  asha.say({ type: 'call-cam-off', id: ben.me.id });
  for (const c of [asha, ben, cara]) assert.deepEqual(seen(c, ben), { cam: false, mic: true, camOff: true });
  assert.deepEqual(ben.heard('call-cam-off'), [{ type: 'call-cam-off', by: 'asha' }]);
  assert.equal(ben.heard('call-muted').length, 0, 'the mic is left alone');
  // The mic going off and on, or a message that crossed with it, doesn't undo it.
  ben.say({ type: 'call', on: true, cam: true, mic: false });
  ben.say({ type: 'call', on: true, cam: true, mic: true, unmute: true });
  assert.deepEqual(seen(asha, ben), { cam: false, mic: true, camOff: true });
  // Muted as well: each comes back by its own press.
  asha.say({ type: 'call-mute', id: ben.me.id });
  ben.say({ type: 'call', on: true, cam: true, mic: true, uncam: true });
  assert.deepEqual(seen(asha, ben), { cam: true, mic: false, muted: true });
  site.videoCalls = false;
  asha.say({ type: 'call-cam-off', id: ben.me.id });
  assert.equal(ben.mic().cam, true);
});
