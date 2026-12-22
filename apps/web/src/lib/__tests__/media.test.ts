import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibrarySource, MovieItem } from '@sang/core';
import { itemFromKey, mergeLocal, playKey } from '../media';
import { playAllAfter, queueMessage, shuffled, takePlayAll } from '../playAll';
import { folderRows, playOrder } from '../../components/library/items';
import { sortItems } from '../../routes/LibraryPage';
import { moved } from '../../routes/PlaylistPage';

const yt = (id: string, name = id): LibrarySource => ({ key: `yt:${id}`, type: 'youtube', id, name });

describe('media items', () => {
  it('go from the key a room plays to an item and back', () => {
    for (const key of ['yt:abcdefghij1', 'drive:abcdefghijklmnopqrstuv', 'url:https://x.example/a.mp4?b=c:d']) expect(playKey(itemFromKey(key)!)).toBe(key);
    expect(itemFromKey('Films/a.mp4')).toBeNull();
    expect(itemFromKey('link:ab12')).toBeNull();
    expect(playKey({ type: 'drive', id: 'x' })).toBeNull();
  });

  it('on the PC: this device’s list, then what only the playlists hold, each once', () => {
    const lists = [{ id: 'p', name: 'P', items: [yt('a'), yt('b'), { type: 'folder', id: '', key: 'folder:' }] }, { id: 'q', name: 'Q', items: [yt('b')] }];
    expect(mergeLocal([yt('a', 'Mine')], lists).map((s) => s.name)).toEqual(['Mine', 'b']);
  });

  it('sort by name, and keep the newest-first order otherwise', () => {
    const list = [{ name: 'Clip 10' }, { name: 'clip 2' }, { name: 'Ant' }];
    expect(sortItems(list, 'az').map((x) => x.name)).toEqual(['Ant', 'clip 2', 'Clip 10']);
    expect(sortItems(list, 'za').map((x) => x.name)).toEqual(['Clip 10', 'clip 2', 'Ant']);
    expect(sortItems(list, 'new')).toEqual(list);
  });
});

describe('Play all', () => {
  const film = (path: string, name: string, over: Partial<MovieItem> = {}): MovieItem => ({ path, name, playable: true, in: [{ lib: 'p', rel: `${name}.mp4`, hidden: false, col: 'f1' }], ...over });
  const movies = [film('drive:2', 'Show S01E02'), film('drive:1', 'Show S01E01'), film('drive:3', 'Show S01E03', { in: [{ lib: 'p', rel: 'x', hidden: true, col: 'f1' }] })];

  it('plays a playlist in order, with a folder’s films in episode order and hidden ones left out', () => {
    expect(folderRows(movies.slice(0, 2)).map((r) => r.movie.path)).toEqual(['drive:1', 'drive:2']);
    const order = playOrder([yt('a'), { type: 'drive', id: 'F', mediaId: 'f1', key: 'f1' }, yt('b')], movies, 'p');
    expect(order.map((x) => x.path)).toEqual(['yt:a', 'drive:1', 'drive:2', 'yt:b']);
  });

  it('hands the rest to the room once, only for the video it was started with', () => {
    playAllAfter('yt:a', 'Mix', [{ path: 'url:https://x.example/b.mp4', title: 'B' }, { path: 'yt:c', title: 'C' }]);
    expect(takePlayAll('yt:a')).toEqual({ type: 'queue-list', name: 'Mix', items: [{ title: 'B', url: 'https://x.example/b.mp4' }, { title: 'C', movie: 'yt:c' }], replace: true });
    expect(takePlayAll('yt:a')).toBeNull();
    playAllAfter('yt:a', 'Mix', [{ path: 'yt:c', title: 'C' }]);
    expect(takePlayAll('yt:other')).toBeNull();
    expect(queueMessage('Mix', Array.from({ length: 80 }, () => ({ path: 'yt:a', title: 'A' }))).items).toHaveLength(50);
  });

  it('shuffles without losing any, and moves one video to its new place', () => {
    expect([...shuffled([1, 2, 3, 4], () => 0)].sort()).toEqual([1, 2, 3, 4]);
    expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('a video taken off Continue watching while it plays here', () => {
  const calls: Array<[string, { movie?: string }]> = [];
  beforeEach(() => {
    calls.length = 0;
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => { calls.push([url, JSON.parse(init.body)]); return Response.json({ ok: true }); });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('isn’t saved again until it’s opened again', async () => {
    const { api } = await import('../api');
    await api.forgetProgress('yt:a');
    await api.saveProgress({ movie: 'yt:a', pos: 90 });
    await api.saveProgress({ movie: 'yt:b', pos: 90 });
    expect(calls.map(([u, b]) => [u, b.movie])).toEqual([['/api/progress/forget', 'yt:a'], ['/api/progress', 'yt:b']]);
    api.watching('yt:a');
    await api.saveProgress({ movie: 'yt:a', pos: 95 });
    expect(calls).toHaveLength(3);
  });
});
