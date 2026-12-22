import { describe, expect, it, vi } from 'vitest';
import type { MovieItem, QueueItem } from '@sang/core';
import { api } from '../api';
import { itemFromKey } from '../media';
import { keyOfLink, movedTo, nextInFolder, pickerGroups, queueSource, queueToSave, saveQueue } from '../queue';

const q = (id: string, over: Partial<QueueItem>): QueueItem => ({ id, movie: null, url: null, title: id, ...over });
const drive = 'd'.repeat(28);

describe('the room’s queue', () => {
  it('knows a video by its key, however its link is written', () => {
    expect(keyOfLink('https://youtu.be/abcdefghij1?t=30')).toBe('yt:abcdefghij1');
    expect(keyOfLink('https://m.youtube.com/watch?app=desktop&v=abcdefghij1')).toBe('yt:abcdefghij1');
    expect(keyOfLink(`https://drive.google.com/file/d/${drive}/view`)).toBe(`drive:${drive}`);
    expect(keyOfLink('https://x.example/a.mp4')).toBe('url:https://x.example/a.mp4');
    expect(queueSource(q('a', { movie: 'Folder/Film.mp4' }))).toBeNull();
  });

  it('moves one video to its new place', () => {
    expect(movedTo(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(movedTo(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });

  it('saves what plays, then the queue, each once, and says how many can’t be saved', () => {
    const now = itemFromKey('yt:abcdefghij1', 'Now');
    const list = [q('b', { url: 'https://x.example/b.mp4', title: 'B' }), q('pc', { movie: 'Film.mp4' }), q('again', { url: 'https://youtu.be/abcdefghij1' }), q('c', { movie: `drive:${drive}`, title: 'C' })];
    const { items, left } = queueToSave(now, list);
    expect(items.map((x) => x.name)).toEqual(['Now', 'B', 'C']);
    expect(left).toBe(1);
    expect(queueToSave(null, [list[1]!], true)).toEqual({ items: [], left: 2 });
  });

  it('makes the playlist in order, using what’s in the Library already, and carries on past one that fails', async () => {
    const add = vi.spyOn(api, 'updateLibrary').mockImplementation(async (_id, input) => {
      if ('link' in (input.add || {}) && (input.add as { link: string }).link.includes('gone')) throw new Error('gone');
      return {} as never;
    });
    const mine = { ...itemFromKey('yt:abcdefghij1', 'Mine')!, mediaId: 'm1' };
    const lib = { hosted: true, videos: [mine], create: vi.fn(async () => 'new'), refresh: vi.fn() };
    const items = [itemFromKey('yt:abcdefghij1', 'Mine')!, itemFromKey('url:https://x.example/gone.mp4', 'Gone')!, itemFromKey('url:https://x.example/b.mp4', 'B')!];
    expect(await saveQueue(lib, 'Friday', items)).toEqual({ id: 'new', saved: 2, failed: 1 });
    expect(add.mock.calls.map((c) => c[1].add)).toEqual([{ media: 'm1' }, { link: 'https://x.example/gone.mp4', title: 'Gone' }, { link: 'https://x.example/b.mp4', title: 'B' }]);
    expect(lib.refresh).toHaveBeenCalled();
    add.mockRestore();
  });
});

describe('what a room can pick from', () => {
  const film = (path: string, name: string, where: NonNullable<MovieItem['in']>): MovieItem => ({ path, name, playable: true, in: where });
  const movies = [
    film('drive:2', 'Show S01E02', [{ lib: 'b', rel: 'Show S01E02.mp4', col: 'f', colName: 'Show' }]),
    film('drive:1', 'Show S01E01', [{ lib: 'b', rel: 'Show S01E01.mp4', col: 'f', colName: 'Show' }]),
    film('yt:z', 'Zed', [{ lib: 'a', rel: 'Zed' }, { lib: 'b', rel: 'Zed' }]),
    film('yt:h', 'Hidden', [{ lib: 'a', rel: 'Hidden', hidden: true }]),
    film('yt:m', 'Mine', [{ lib: '@mine', rel: 'Mine' }]),
  ];
  it('groups them by playlist, folders in episode order', () => {
    const groups = pickerGroups(movies, [{ id: 'a', name: 'First' }, { id: 'b', name: 'Second' }]);
    expect(groups.map((g) => [g.name, g.films.map((m) => m.path)])).toEqual([
      ['First', ['yt:z']], ['Show', ['drive:1', 'drive:2']], ['Second', ['yt:z']], ['Your videos', ['yt:m']],
    ]);
  });
  it('offers the next episode only within a folder', () => {
    expect(nextInFolder(movies, 'drive:1')?.path).toBe('drive:2');
    expect(nextInFolder(movies, 'drive:2')).toBeNull();
    expect(nextInFolder(movies, 'yt:z')).toBeNull();
    expect(nextInFolder(movies, null)).toBeNull();
  });
});
