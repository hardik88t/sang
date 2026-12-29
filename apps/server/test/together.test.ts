import { evictDurableObject } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';
import { objectOf, reset, Visitor } from './helpers.ts';

afterEach(() => reset());

it('chat, reactions and the call go on after the room slept', async () => {
  const ann = await new Visitor().signIn('ann');
  const bob = await new Visitor().signIn('bob');
  const room = await ann.room();
  const a = await ann.enter(room.id);
  const { id } = await a.wait('welcome');
  a.say({ t: 'call.join', mic: true, cam: false, video: false });
  a.say({ t: 'chat.say', key: 'one', text: 'hello' });
  a.say({ t: 'react.send', emoji: '🔥', size: 2, key: 'two' });
  await a.wait('react.show');
  await evictDurableObject(await objectOf(room.id));

  const b = await bob.enter(room.id);
  const lines = (await b.wait('chat.all')).lines.map((l) => l.text);
  expect(lines).toEqual(['ann joined', 'ann started a call', 'hello', 'bob joined']);
  expect((await b.wait('call.seats')).seats).toEqual([{ id, n: 1, mic: true, cam: false }]);
  b.say({ t: 'call.join', mic: true, cam: false, video: false });
  b.say({ t: 'call.signal', to: id, data: { k: 'want', fps: 6 } });
  await a.wait('call.signal');
  // A voice through the room, though it slept: bytes, with the speaker's seat number in front.
  b.say({ t: 'call.through', ids: [id] });
  await a.wait('call.seats', (m) => m.seats[1]?.through?.[0] === id);
  await evictDurableObject(await objectOf(room.id));
  a.ws.send(new Uint8Array([0, 7, 1, 2, 3]));
  await expect.poll(() => b.bytes).toEqual([[0, 0, 0, 1, 0, 7, 1, 2, 3]]);
  a.say({ t: 'chat.say', key: 'three', text: 'still here' });
  await b.wait('chat.line', (m) => m.line.text === 'still here');
});
