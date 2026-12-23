// "Play anyway": the room goes on without whoever is behind, until their video is ready.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoomEngine, makeRoom, running, waitingFor } from '../room.js';

test('a stuck player saying it’s loading again doesn’t stop the room a second time', () => {
  const engine = createRoomEngine({
    send: () => {}, close: () => {}, settings: () => ({ maxPeople: 8, callMax: 6 }),
    media: () => null, title: () => '', canSelect: () => true,
  });
  const room = makeRoom({ id: 'r', name: 'R' });
  const [asha, ben] = ['asha', 'ben'].map((name, i) => {
    const c = { me: { id: i + 1, address: name } };
    c.say = (m) => engine.handle(room, c, c.me, m);
    engine.connect(room, c, c.me);
    c.say({ type: 'hello', name, clientId: name });
    return c;
  });
  room.movie = 'a.mp4';
  room.playing = true;
  const loading = (on, movie = 'a.mp4') => ben.say({ type: 'loading', loading: on, movie });
  loading(true);
  assert.deepEqual([waitingFor(room), running(room)], [['ben'], false]);
  asha.say({ type: 'force' });
  loading(true);
  assert.deepEqual([waitingFor(room), running(room)], [[], true]);
  loading(false);
  loading(true);
  assert.deepEqual(waitingFor(room), ['ben'], 'caught up, then stuck again: waited for again');
});
