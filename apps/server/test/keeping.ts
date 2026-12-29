import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { type File, slices } from '@sang/film-jobs';
import { converter, type Converter as StandIn } from '@sang/film-jobs/testing';
import { type KeptFilm, routes } from '@sang/protocol';
import { vi } from 'vitest';
import { CONVERTER } from '../src/kept/converter.ts';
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
/** Until its job has tidied up too, a film takes all it was promised. */
export const settled = () =>
  eventually(async () => !(await rows('SELECT id FROM film_jobs WHERE ended_at IS NULL')).length);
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

/** Every job from now on has a converter that makes no films, but reads and writes what the real one would. */
export function withConverter(setUp: (box: StandIn) => void = () => {}) {
  const boxes: StandIn[] = [];
  const { FILMS } = env;
  if (!FILMS) throw new Error('There is no bucket');
  const shelf = {
    put: (key: string, bytes: ArrayBuffer | Uint8Array) => FILMS.put(key, bytes),
    async whole(file: File) {
      const bytes = new Uint8Array(file.size);
      let at = 0;
      for (const { key, offset, length } of slices(file, 0, file.size - 1)) {
        const part = await FILMS.get(key, { range: { offset, length } });
        if (!part) throw new Error('A part of the film is gone');
        bytes.set(await part.bytes(), at);
        at += length;
      }
      return bytes;
    },
  };
  vi.spyOn(CONVERTER, 'isOn').mockReturnValue(true);
  vi.spyOn(CONVERTER, 'of').mockImplementation(() => {
    const box = converter(shelf, { sleep: () => scheduler.wait(1) });
    setUp(box);
    boxes.push(box);
    return box;
  });
  return boxes;
}
