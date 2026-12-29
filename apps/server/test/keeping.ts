import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { type KeptFilm, routes } from '@sang/protocol';
import { eventually, objectOf, type Seat, type Visitor } from './helpers.ts';

// For the tests of films kept in Sang.

const { kept, library } = routes;
export const MB = 1024 * 1024;

export const add = async (who: Visitor, link: string, more: object = {}) =>
  (await who.call(library.add, { links: [link], ...more })).videos[0]?.key ?? '';
export const until = (who: Visitor, key: string, state: KeptFilm['state'], more: object = {}) =>
  eventually(async () => {
    const now = await who.call(kept.get, { key, ...more });
    return now.state === state && now;
  }, `"${state}"`);
export const keep = async (who: Visitor, key: string) => {
  await who.call(kept.keep, { key });
  return until(who, key, 'ready');
};
/** Puts a film on in a room. The lobby knows of it a few seconds later, and here at once. */
export async function putOn(room: string, seat: Seat, key: string, title = 'Harbour') {
  const { turn } = await seat.wait('pb.state');
  seat.say({ t: 'q.cmd', id: 1, turn, cmd: { do: 'put', item: { key, title } } });
  const { film: on } = await seat.wait('pb.film', (m) => m.film?.key === key);
  const object = await objectOf(room);
  await runInDurableObject(object, (_room, { storage: { kv } }) =>
    kv.put('lobby', { ...kv.get<object>('lobby'), at: 0 }),
  );
  await runDurableObjectAlarm(object);
  await eventually(async () => (await rows(`SELECT id FROM rooms WHERE now ->> '$.film.key' = '${key}'`)).length);
  return on;
}
export const files = async () => (await env.FILMS?.list())?.objects.map(({ key }) => key) ?? [];
export const rows = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
