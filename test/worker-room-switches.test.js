// The hosted room (Durable Object) keeps the admin's switches through
// hibernation and applies a change to the people already in the room.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../worker/src/room.js';

function fakeState(store = new Map()) {
  return {
    store,
    storage: {
      get: async (k) => store.get(k),
      put: async (k, v) => { store.set(k, v); },
      delete: async (k) => { store.delete(k); },
      deleteAll: async () => store.clear(),
    },
    getWebSockets: () => [],
  };
}

const push = (room, sw) => room.fetch(new Request('https://room/switches', {
  method: 'POST',
  headers: { 'X-Sang-Room': 'r1', 'X-Sang-Room-Name': 'R1', 'X-Sang-Switches': JSON.stringify(sw) },
}));

test('room switches: a push applies to people in the room and is kept for a woken room', async () => {
  const state = fakeState();
  const room = new Room(state, {});
  let res = await (await push(room, { videoCalls: false, callMax: 3 })).json();
  assert.equal(res.changed, true);
  assert.equal(room.engine.features().calls, false);
  assert.equal(room.engine.features().callMax, 3);

  // Someone in the room hears the new state at once.
  const sent = [];
  const ws = { send: (m) => sent.push(JSON.parse(m)) };
  room.room.clients.set(ws, { id: 1, name: 'ravi', account: 'ravi', voice: true, call: null });
  res = await (await push(room, { videoCalls: true, voiceChat: false, callMax: 3 })).json();
  assert.equal(res.changed, true);
  const last = sent.filter((m) => m.type === 'state').at(-1);
  assert.equal(last.features.voice, false);
  assert.equal(last.features.calls, true);
  assert.equal(room.room.clients.get(ws).voice, false);

  // The same switches again: nothing sent.
  const before = sent.length;
  res = await (await push(room, { videoCalls: true, voiceChat: false, callMax: 3 })).json();
  assert.equal(res.changed, false);
  assert.equal(sent.length, before);

  // A new instance (woken from hibernation) reads them back from storage.
  const woken = new Room(fakeState(state.store), { SANG_SWITCHES: '{"voiceChat":true}' });
  await woken.load('r1', 'R1');
  assert.equal(woken.engine.features().voice, false);
  assert.equal(woken.engine.features().callMax, 3);
});
