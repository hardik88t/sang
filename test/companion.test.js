// A companion device: the same account's second device that plays no film.
// It chats and reacts like anyone, but the room never waits for it, it can't
// start a share, and it counts as the same person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoomEngine, makeRoom, headcount, waitingFor } from '../room.js';

function setup() {
  const engine = createRoomEngine({
    send: (c, m) => c.got.push(m), close: () => {},
    settings: () => ({ maxPeople: 8 }), media: () => null, title: () => '', canSelect: () => true,
  });
  const room = makeRoom({ id: 'r', name: 'R', maxPeople: 2 });
  let id = 1;
  const enter = (who, hello = {}) => {
    const c = { got: [], me: { id: id++, address: who, account: who } };
    engine.connect(room, c, c.me);
    engine.handle(room, c, c.me, { type: 'hello', name: who, clientId: `${who}-${c.me.id}`, ...hello });
    return c;
  };
  const say = (c, msg) => engine.handle(room, c, c.me, msg);
  const last = (c) => c.got.filter((m) => m.type === 'state').at(-1);
  return { engine, room, enter, say, last };
}

test('a companion is told apart in the room, and is the same person', () => {
  const { room, enter, last } = setup();
  const laptop = enter('asha');
  const phone = enter('asha', { companion: true });
  enter('ben');
  assert.equal(headcount(room), 2);
  assert.deepEqual(last(laptop).users.map((u) => u.companion), [false, true, false]);
  assert.equal(last(phone).users[1].companion, true);
});

test('the room never waits for a companion, and a companion can’t make it wait', () => {
  const { room, enter, say, last } = setup();
  const laptop = enter('asha');
  const phone = enter('asha', { companion: true });
  say(laptop, { type: 'select', movie: 'a.mp4' });
  say(phone, { type: 'loading', loading: true, movie: 'a.mp4' });
  assert.deepEqual(waitingFor(room), []);
  say(laptop, { type: 'loading', loading: true, movie: 'a.mp4' });
  assert.deepEqual(waitingFor(room), ['asha']);
  // Turned on while still loading: no longer waited for.
  const tab = enter('asha');
  say(tab, { type: 'loading', loading: true, movie: 'a.mp4' });
  say(tab, { type: 'companion', on: true });
  say(laptop, { type: 'loading', loading: false, movie: 'a.mp4' });
  assert.deepEqual(waitingFor(room), []);
  assert.equal(last(tab).users.at(-1).companion, true);
});

test('a companion can play, pause and seek, but not share a file', () => {
  const { room, enter, say } = setup();
  enter('asha');
  const phone = enter('asha', { companion: true });
  say(phone, { type: 'select', movie: 'a.mp4' });
  say(phone, { type: 'play', pos: 5 });
  assert.equal(room.playing, true);
  say(phone, { type: 'seek', pos: 40 });
  assert.equal(room.pos, 40);
  say(phone, { type: 'p2p-start', title: 'x' });
  assert.equal(room.p2p, null);
});

test('the film’s length comes from a device that plays it, once', () => {
  const { room, enter, say, last } = setup();
  const laptop = enter('asha');
  const phone = enter('asha', { companion: true });
  say(laptop, { type: 'select', movie: 'a.mp4' });
  say(phone, { type: 'length', movie: 'a.mp4', secs: 99 });
  assert.equal(last(phone).length, null, 'a companion has no video to measure');
  say(laptop, { type: 'length', movie: 'b.mp4', secs: 50 });
  assert.equal(last(phone).length, null, 'not this film');
  say(laptop, { type: 'length', movie: 'a.mp4', secs: 7200 });
  assert.equal(last(phone).length, 7200);
  say(laptop, { type: 'select', movie: 'b.mp4' });
  assert.equal(last(phone).length, null);
  assert.equal(room.movie, 'b.mp4');
});
