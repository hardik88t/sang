import { env } from 'cloudflare:workers';
import { routes } from '@sang/protocol';
import { afterEach, expect, it, vi } from 'vitest';
import { answerRoom } from '../src/rooms/asks.ts';
import { reset, Visitor } from './helpers.ts';
import { driveLink, folderLink, Internet, youTubeLink } from './internet.ts';

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

/** Lists made inside the statement itself, which are as long as what was asked for, and what is public. */
const SMALL =
  /^SCAN (k|x|n|inside|(items|playlists) USING INDEX \w+_public|CONSTANT ROW|json_each|\(subquery-\d+\)|\w+ VIRTUAL TABLE.*|k VIRTUAL.*)( |$)/;

it('finds everything by index: no page costs what’s in all of Sang', async () => {
  const net = new Internet();
  net.files.set('one', 1);
  net.folders.set('show', ['a', 'b']);
  const asked = new Set<string>();
  const { prepare } = Object.getPrototypeOf(env.DB) as D1Database;
  vi.spyOn(Object.getPrototypeOf(env.DB) as D1Database, 'prepare').mockImplementation(function (this: D1Database, sql) {
    asked.add(sql);
    return prepare.call(this, sql);
  });

  const { library, playlists, films } = routes;
  const ann = await new Visitor().signIn('ann');
  const { videos } = await ann.call(library.add, { links: [driveLink('one'), youTubeLink('song')] });
  const [key = ''] = videos.map((v) => v.key);
  const { playlists: followed } = await ann.call(library.add, { links: [folderLink('show')] });
  const { id, share } = await ann.call(playlists.create, { name: 'Night', visibility: 'unlisted' });
  await ann.call(playlists.put, { id, keys: videos.map((v) => v.key) });
  await ann.call(playlists.put, { id, playlist: followed[0]?.id ?? '' });
  await ann.call(playlists.move, { id, key, after: videos[1]?.key ?? null });
  const ben = await new Visitor().signIn('ben');
  await ben.call(library.open, { share: share ?? '' });
  const room = await ann.room('Night', { playlists: [id] });
  for (const who of [ann, ben]) {
    for (const where of ['mine', 'shared', 'history', 'all', id, followed[0]?.id] as 'mine'[]) {
      if (who === ben && where === (followed[0]?.id as string)) continue;
      for (const more of [{}, { q: 'a b', sort: 'az' as const }, { loose: 'yes' as const }])
        await who.call(library.videos, { in: where, ...more });
    }
    await who.call(library.home, {});
    await who.call(playlists.list, { with: key });
    await who.call(playlists.list, { room: room.id });
    await who.call(library.video, { key });
    await who.call(films.cards, { keys: key });
    await who.call(films.open, { key });
    await answerRoom(env, 'film.open', { key, account: who.name });
    await who.call(films.progress, { key, at: 10, length: 60 });
    await who.call(library.watched, { keys: [key], watched: true });
    await who.call(library.watched, { keys: [key], watched: false });
    await who.call(library.forgetPlayed, { keys: [key] });
  }
  await answerRoom(env, 'progress.save', { accounts: ['ann', ben.name], key, at: 5, length: null });
  await ann.call(library.change, { key, title: 'Other' });
  await ann.call(playlists.takeOut, { id, keys: [key] });
  await ann.call(playlists.remove, { id: followed[0]?.id ?? '' });
  await ann.call(library.remove, { keys: [key] });
  vi.restoreAllMocks();

  expect(asked.size).toBeGreaterThan(40);
  const scans: string[] = [];
  for (const sql of asked) {
    if (!/^\s*(select|insert|update|delete|with)/i.test(sql)) continue;
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .bind(...Array.from({ length: (sql.match(/\?/g) ?? []).length }, () => null))
      .all<{ detail: string }>();
    for (const { detail } of results)
      if (detail.startsWith('SCAN') && !SMALL.test(detail))
        scans.push(`${detail}\n    ${sql.replace(/\s+/g, ' ').slice(0, 1500)}`);
  }
  expect(scans).toEqual([]);
});
