import { env } from 'cloudflare:workers';
import { routes, type Storage, type StoredFilm } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { doChores } from '../src/kept/chores.ts';
import { clearing } from '../src/kept/clean.ts';
import { reset, Visitor } from './helpers.ts';
import { filmOf, Internet, zipOf } from './internet.ts';
import { add, files, keep as keepIt, MB, putOn, rows, settled } from './keeping.ts';

const { admin, kept, library, playlists, storage } = routes;
const DAY = 24 * 3600_000;
const LINK = 'https://films.example/harbour.mp4';
const OTHER = 'https://films.example/tide.mp4';

let net: Internet;
let ann: Visitor;
let ben: Visitor;
let boss: Visitor;
beforeEach(async () => {
  net = new Internet();
  net.zips.set(LINK, filmOf(9 * MB, 3));
  net.zips.set(OTHER, filmOf(2 * MB, 5));
  [ann, ben, boss] = await Promise.all([
    new Visitor().signIn('ann'),
    new Visitor().signIn('ben'),
    new Visitor().signIn('boss', 'admin'),
  ]);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

async function keep(who: Visitor, key: string) {
  await keepIt(who, key);
  await settled();
}
const PUBLIC = { visibility: 'public' };
const look = (more: object = {}): Promise<Storage> => boss.call(storage.look, more);
const only = async (): Promise<StoredFilm> => (await look()).films[0] ?? expect.unreachable();
const titles = async (more: object) => (await look(more)).films.map(({ film }) => film?.title ?? null);
/** As if all of it had happened so much earlier. */
const age = (ms: number) =>
  env.DB.prepare('UPDATE kept SET created_at = created_at - ?1, since = since - ?1, used_at = used_at - ?1')
    .bind(ms)
    .run();

it('opens for the admin only, and so does every change to a copy [Q-225]', async () => {
  const key = await add(ann, LINK, PUBLIC);
  await keep(ann, key);
  const { id } = await only();
  expect((await ann.no(storage.look, {})).status).toBe(403);
  expect((await ann.no(storage.clearing, {})).status).toBe(403);
  expect((await ann.no(storage.clear, { ids: [id] })).status).toBe(403);
  expect((await ann.no(storage.keep, { id, keep: 'forever' })).status).toBe(403);
  for (const route of [storage.onlyMine, storage.remove, storage.removeFilm])
    expect((await ann.no(route, { id })).status).toBe(403);
  expect(await only()).toMatchObject({ id, by: 'ann', keep: 'auto' });
});

it('lists what there is, whose it is and what it takes, in the order asked for', async () => {
  const [one, two] = [await add(ann, LINK, PUBLIC), await add(ben, OTHER, PUBLIC)];
  await keep(ann, one);
  await keep(ben, two);
  const all = await look();
  expect(all).toMatchObject({
    total: 2,
    used: 11 * MB,
    limit: 50e9,
    more: false,
    people: [
      { name: 'ann', bytes: 9 * MB, films: 1 },
      { name: 'ben', bytes: 2 * MB, films: 1 },
    ],
  });
  expect(all.films).toMatchObject([
    { by: 'ben', film: { key: two }, state: 'ready', bytes: 2 * MB, libraries: 1, lately: false, work: null },
    { by: 'ann', film: { key: one }, bytes: 9 * MB },
  ]);
  const [big, small] = [all.films[1]?.film?.title, all.films[0]?.film?.title];
  expect(await titles({ sort: 'old' })).toEqual([big, small]);
  expect(await titles({ sort: 'large' })).toEqual([big, small]);
  expect(await titles({ sort: 'small' })).toEqual([small, big]);
  expect(await titles({ sort: 'who' })).toEqual([big, small]);
  expect(await titles({ by: 'ben' })).toEqual([small]);
  expect(await titles({ pinned: 'yes' })).toEqual([]);
  expect(await look({ n: 1 })).toMatchObject({ films: [{ by: 'ben' }], more: true, total: 2 });
});

it('says whose a private film is and what it takes, but not which, and it can’t be taken [Q-226]', async () => {
  const key = await add(ann, LINK);
  await keep(ann, key);
  const film = await only();
  expect(film).toMatchObject({ by: 'ann', film: null, bytes: 9 * MB });
  expect(JSON.stringify(await look())).not.toMatch(/harbour|Harbour/);
  expect(await boss.no(storage.onlyMine, { id: film.id })).toEqual({
    status: 403,
    text: 'It’s someone’s private film, so it can’t go in your Library. You can delete it',
  });
  await boss.call(storage.removeFilm, { id: film.id });
  expect((await ann.call(library.videos, { in: 'mine' })).videos).toEqual([]);
  const { entries } = await boss.call(admin.log, {});
  expect(entries[0]).toMatchObject({ what: 'film.remove', whom: 'ann', detail: null });
});

it('names the zip an episode came out of, and its own size [Q-227]', async () => {
  const zip = 'https://films.example/show.zip';
  net.zips.set(zip, await zipOf([{ name: 'One.mp4', bytes: filmOf(3 * MB, 9), squeezed: true }]));
  const { playlists: made } = await boss.call(library.add, { links: [zip] });
  const { videos } = await boss.call(library.videos, { in: made[0]?.id as 'mine' });
  await keep(boss, videos[0]?.key ?? '');
  expect(await only()).toMatchObject({ film: { title: 'One', zip: made[0]?.name }, bytes: 3 * MB, libraries: 1 });
});

it('keeps a copy a week, 30 days or for good, counted from now [Q-228]', async () => {
  await keep(ann, await add(ann, LINK));
  const { id } = await only();
  for (const [how, days] of [
    ['week', 7],
    ['month', 30],
  ] as const) {
    await boss.call(storage.keep, { id, keep: how });
    const { keep: is, goesAt } = await only();
    expect([is, Math.round(((goesAt ?? 0) - Date.now()) / DAY)]).toEqual([how, days]);
  }
  expect((await look({ pinned: 'yes' })).films).toHaveLength(1);
  await boss.call(storage.keep, { id, keep: 'forever' });
  expect(await only()).toMatchObject({ keep: 'forever', goesAt: null });
  await age(400 * DAY);
  await doChores(env, Date.UTC(2027, 0, 1, 22, 3));
  expect(await only()).toMatchObject({ id });
  expect((await boss.no(storage.keep, { id: 'nothing', keep: 'week' })).status).toBe(404);
});

it('takes a film out of everyone else’s Library, and the copy is the admin’s [Q-229]', async () => {
  const key = await add(ann, LINK, PUBLIC);
  await add(ben, LINK);
  const { id: list } = await ben.call(playlists.create, { name: 'Night', visibility: 'private' });
  await ben.call(playlists.put, { id: list, keys: [key] });
  await keep(ann, key);
  const { id, libraries } = await only();
  expect(libraries).toBe(2);
  await boss.call(storage.onlyMine, { id });
  expect(await only()).toMatchObject({ id, by: 'boss', libraries: 1, film: { key } });
  for (const who of [ann, ben]) expect((await who.call(library.videos, { in: 'mine' })).videos).toEqual([]);
  expect((await ben.call(library.videos, { in: list as 'mine' })).videos).toEqual([]);
  expect((await boss.call(library.videos, { in: 'mine' })).videos).toMatchObject([{ key, mine: true }]);
  expect((await ann.no(kept.get, { key })).status).toBe(404);
});

it('deletes a copy and its files, and the film stays in every Library', async () => {
  const key = await add(ann, LINK);
  await keep(ann, key);
  await boss.call(storage.remove, { id: (await only()).id });
  expect([await files(), (await look()).total]).toEqual([[], 0]);
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'none' });
});

it('deletes the copy, its files and the film from every Library, and stops it where it’s on [Q-230]', async () => {
  const key = await add(ann, LINK, PUBLIC);
  await add(ben, LINK);
  await keep(ann, key);
  const room = await ann.room();
  const seat = await ann.enter(room.id);
  const on = await putOn(room.id, seat, key);
  const { id, film } = await only();
  await boss.call(storage.removeFilm, { id });
  await seat.wait('pb.film', (m) => m.film === null);
  await seat.wait('chat.line', (m) => m.line.text === `${on?.title} stopped: the admin deleted it`);
  expect([await files(), await rows('SELECT * FROM kept')]).toEqual([[], []]);
  for (const who of [ann, ben]) expect((await who.call(library.videos, { in: 'mine' })).videos).toEqual([]);
  const { entries } = await boss.call(admin.log, {});
  expect(entries[0]).toMatchObject({ what: 'film.remove', whom: 'ann', detail: film?.title });
});

/** A film past its time, one in nobody's Library, one there twice, and files that no film has. */
async function makeMess() {
  const [old, lost, one, same, good] = ['old', 'lost', 'one', 'same', 'good'].map(
    (n) => `https://films.example/${n}.mp4`,
  ) as [string, string, string, string, string];
  for (const [i, link] of [old, lost, one, same, good].entries()) net.zips.set(link, filmOf((i + 1) * MB, 2 * i + 3));
  const keys: Record<string, string> = {};
  for (const link of [old, lost, one, same, good]) {
    keys[link] = await add(boss, link);
    await keep(boss, keys[link]);
  }
  await age(2 * 3600_000);
  await env.DB.prepare("UPDATE kept SET keep = 'week', until = 5 WHERE id = (SELECT kept_id FROM videos WHERE id = ?)")
    .bind(keys[old])
    .run();
  await env.DB.prepare('DELETE FROM items WHERE video_id = ?').bind(keys[lost]).run();
  await env.DB.prepare(`UPDATE kept SET print = 'p' WHERE id IN (SELECT kept_id FROM videos WHERE id IN (?, ?))`)
    .bind(keys[one], keys[same])
    .run();
  await env.FILMS?.put('films/nobody/a-1-film/00000', new Uint8Array(1000));
  await env.FILMS?.put('work/gone/head', new Uint8Array(500));
  // The bucket's own clock can't be moved, so this one's is.
  vi.setSystemTime(Date.now() + 11 * 60_000);
  return { same: keys[same] ?? '', one: keys[one] ?? '' };
}

it('says what cleaning up takes and gives back, and then takes just that [Q-223]', async () => {
  const { one, same } = await makeMess();
  const before = await look();
  const what = await boss.call(storage.clearing, {});
  expect(what.groups).toEqual([
    { why: 'past', count: 1, bytes: 1 * MB },
    { why: 'twice', count: 1, bytes: 4 * MB },
    { why: 'unwanted', count: 1, bytes: 2 * MB },
    { why: 'files', count: 2, bytes: 1500 },
  ]);
  expect(what.bytes).toBe(7 * MB + 1500);
  // Since then one more could go. It wasn't in the question.
  await env.DB.prepare("UPDATE kept SET keep = 'week', until = 5 WHERE bytes = ?")
    .bind(5 * MB)
    .run();
  expect(await boss.call(storage.clear, { ids: what.ids })).toEqual({ bytes: what.bytes });
  const after = await look();
  expect([before.used - after.used, after.total]).toEqual([7 * MB, 2]);
  // Whoever had the second copy plays the first.
  const has = await rows<{ kept: string }>(`SELECT kept_id AS kept FROM videos WHERE id IN ('${one}', '${same}')`);
  expect(has[0]?.kept).toBeTruthy();
  expect(has[0]).toEqual(has[1]);
  expect((await files()).filter((name) => /nobody|gone/.test(name))).toEqual([]);
});

it('does the same by itself once a night, and only makes room in the other hours [Q-224]', async () => {
  await makeMess();
  await doChores(env, Date.UTC(2027, 0, 1, 5, 2));
  expect((await look()).total).toBe(4); // the one past its time
  expect((await files()).filter((name) => /nobody|gone/.test(name))).toHaveLength(2);
  await doChores(env, Date.UTC(2027, 0, 1, 22, 2));
  expect((await look()).total).toBe(2);
  expect((await files()).filter((name) => /nobody|gone/.test(name))).toEqual([]);
});

it('leaves files it doesn’t know alone in a bucket that isn’t its own, and still deletes what is past its time', async () => {
  await makeMess();
  const { SWEEPS: _, ...shared } = env;
  const { groups } = await clearing(shared);
  expect(groups.map(({ why }) => why)).toEqual(['past', 'twice', 'unwanted']);
  await doChores(shared, Date.UTC(2027, 0, 1, 22, 2));
  expect((await look()).total).toBe(2);
  expect((await files()).filter((name) => /nobody|gone/.test(name))).toHaveLength(2);
});
