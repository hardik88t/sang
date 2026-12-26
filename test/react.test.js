// Reactions: big ones, the marks they leave on the film's timeline, reactions on
// chat messages, who is typing, and the 3-2-1 start.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRoomEngine, makeRoom, addMark, MARKS_KEEP } from '../room.js';

let nextId = 1;
function engineRoom(site = {}) {
  const engine = createRoomEngine({
    send: (c, m) => c.got.push(m), close: () => {},
    settings: () => ({ maxPeople: 8, ...site }), media: () => null, title: () => '', canSelect: () => true,
  });
  const room = makeRoom({ id: 'r', name: 'R' });
  const enter = (name) => {
    const c = { got: [], me: { id: nextId++, address: name } };
    engine.connect(room, c, c.me);
    c.say = (msg) => engine.handle(room, c, c.me, msg);
    c.all = (type) => c.got.filter((m) => m.type === type);
    c.say({ type: 'hello', name, clientId: name });
    return c;
  };
  return { engine, room, enter };
}

test('a reaction carries its size, and only 1, 2 or 3', () => {
  const { enter } = engineRoom();
  const [a, b] = [enter('Asha'), enter('Ben')];
  for (const size of [undefined, 2, 3, 99, 'x']) a.say({ type: 'react', emoji: '🔥', size });
  assert.deepEqual(b.all('react').map((m) => m.size), [1, 2, 3, 1, 1]);
});

test('reactions stay on the film’s timeline for whoever joins later, and go with the film', () => {
  const { room, enter } = engineRoom();
  const a = enter('Asha');
  a.say({ type: 'react', emoji: '😂' });
  assert.equal(room.marks, null, 'no film, no mark');
  a.say({ type: 'select', movie: 'one.mp4' });
  a.say({ type: 'seek', pos: 62 });
  a.say({ type: 'react', emoji: '😂' });
  a.say({ type: 'react', emoji: '😂' });
  a.say({ type: 'react', emoji: 'not an emoji' });
  assert.deepEqual(enter('Ben').all('welcome')[0].marks, { movie: 'one.mp4', list: [[60, '😂', 2]] });
  a.say({ type: 'select', movie: 'two.mp4' });
  a.say({ type: 'react', emoji: '🔥' });
  assert.deepEqual(room.marks, { movie: 'two.mp4', list: [[0, '🔥', 1]] });
});

test('the timeline keeps only so many marks, dropping the smallest', () => {
  const room = { movie: 'm' };
  addMark(room, '😂', 0);
  addMark(room, '😂', 0);
  for (let i = 1; i <= MARKS_KEEP + 20; i++) addMark(room, '🔥', i * 5);
  assert.equal(room.marks.list.length, MARKS_KEEP);
  assert.deepEqual(room.marks.list[0], [0, '😂', 2]);
});

test('one reaction each on a chat message, and the same again takes it back', () => {
  const { room, enter } = engineRoom();
  const [a, b] = [enter('Asha'), enter('Ben')];
  a.say({ type: 'chat', text: 'hello' });
  const { id } = b.all('chat').at(-1);
  const now = () => room.chat.find((c) => c.id === id).reacts;
  a.say({ type: 'chat-react', id, emoji: '❤️' });
  b.say({ type: 'chat-react', id, emoji: '❤️' });
  assert.deepEqual(now(), [{ emoji: '❤️', names: ['Asha', 'Ben'] }]);
  b.say({ type: 'chat-react', id, emoji: '😂' });
  assert.deepEqual(now(), [{ emoji: '❤️', names: ['Asha'] }, { emoji: '😂', names: ['Ben'] }]);
  b.say({ type: 'chat-react', id, emoji: '😂' });
  b.say({ type: 'chat-react', id, emoji: 'words' });
  b.say({ type: 'chat-react', id: 'nope', emoji: '😂' });
  assert.deepEqual(now(), [{ emoji: '❤️', names: ['Asha'] }]);
  assert.deepEqual(a.all('chat-react').at(-1), { type: 'chat-react', id, reacts: now() });
});

test('typing is told to the others only, and to nobody when chat is off', () => {
  const { enter } = engineRoom();
  const [a, b] = [enter('Asha'), enter('Ben')];
  a.say({ type: 'typing' });
  assert.equal(b.all('typing')[0].from, 'Asha');
  assert.equal(a.all('typing').length, 0);
  const off = engineRoom({ chat: false });
  const [c, d] = [off.enter('Asha'), off.enter('Ben')];
  c.say({ type: 'typing' });
  assert.equal(d.all('typing').length, 0);
  // The same when only this room has its chat off.
  const own = engineRoom();
  const [e, g] = [own.enter('Asha'), own.enter('Ben')];
  e.say({ type: 'chat', text: 'hello' });
  const { id } = g.all('chat').at(-1);
  own.room.rules = { chat: false };
  e.say({ type: 'typing' });
  g.say({ type: 'chat-react', id, emoji: '❤️' });
  assert.equal(g.all('typing').length, 0);
  assert.equal(e.all('chat-react').length, 0);
});

test('3-2-1 starts the film for everyone, unless someone moves it first', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { room, enter } = engineRoom();
    const [a, b] = [enter('Asha'), enter('Ben')];
    a.say({ type: 'countdown' });
    assert.equal(b.all('countdown').length, 0, 'nothing to start');
    a.say({ type: 'select', movie: 'one.mp4' });
    a.say({ type: 'countdown' });
    b.say({ type: 'countdown' });
    assert.deepEqual(b.all('countdown'), [{ type: 'countdown', secs: 3, by: 'Asha' }]);
    mock.timers.tick(2999);
    assert.equal(room.playing, false);
    mock.timers.tick(1);
    assert.equal(room.playing, true);

    b.say({ type: 'pause' });
    a.say({ type: 'countdown' });
    b.say({ type: 'pause' });
    assert.equal(a.all('countdown').at(-1).secs, 0);
    mock.timers.tick(5000);
    assert.equal(room.playing, false, 'stopped');

    a.say({ type: 'countdown' });
    a.say({ type: 'select', movie: 'two.mp4' });
    mock.timers.tick(5000);
    assert.equal(room.playing, false, 'another film');
  } finally { mock.timers.reset(); }
});
