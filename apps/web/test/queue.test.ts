import type { QueueItem } from '@sang/protocol';
import { afterEach, expect, it, vi } from 'vitest';
import { following } from '../src/features/queue/bring.ts';
import { nextEpisode } from '../src/features/queue/nextEpisode.ts';
import { beforeOf, goesOut, keepable, moved, sameEntries } from '../src/features/queue/order.ts';

const item = (key: string, id = key): QueueItem => ({ id, key, title: key, by: { account: 'asha', name: 'asha' } });
const items = (...keys: string[]) => keys.map((key) => item(key));
afterEach(() => void vi.unstubAllGlobals());

it('moves one video to its new place, and says before which one that is', () => {
  const down = moved(items('a', 'b', 'c'), 0, 2);
  expect(down.map((x) => x.key)).toEqual(['b', 'c', 'a']);
  expect(beforeOf(down, 2)).toBeNull();
  const up = moved(items('a', 'b', 'c'), 2, 0);
  expect(up.map((x) => x.key)).toEqual(['c', 'a', 'b']);
  expect(beforeOf(up, 0)).toBe('a');
  expect([sameEntries(up, down), sameEntries(up, items('a', 'b'))]).toEqual([true, false]);
});

it('takes a row out when it’s pulled far, or quickly', () => {
  expect([goesOut(150, 900, 360), goesOut(-60, 80, 360), goesOut(60, 900, 360), goesOut(20, 10, 360)]).toEqual([
    true,
    true,
    false,
    false,
  ]);
});

it('keeps all of it in its order, each once, and says how many can’t be kept [Q-377]', () => {
  const waiting = [item('b'), item('shared:3'), item('a', 'again'), item('c')];
  const queue = { now: item('a'), items: waiting, earlier: [item('z')] };
  expect(keepable(queue)).toEqual({ keys: ['z', 'a', 'b', 'c'], left: 1 });
  expect(keepable({ now: item('shared:3'), items: [], earlier: [] })).toEqual({ keys: [], left: 1 });
  expect(keepable({ now: null, items: [], earlier: [] })).toEqual({ keys: [], left: 0 });
});

it('brings a playlist whole around the video it’s begun at, as much as a queue holds', async () => {
  const all = Array.from({ length: 720 }, (_, i) => ({
    key: `v${i}`,
    title: `${i}`,
    hidden: i === 3,
    closed: i === 4,
  }));
  vi.stubGlobal('fetch', async (path: string) => {
    const { pathname, searchParams } = new URL(path, 'https://sang.test');
    if (pathname !== '/api/videos') return Response.json({ name: 'Long one' });
    const at = Number(searchParams.get('cursor') ?? 0);
    return Response.json({ videos: all.slice(at, at + 100), next: at + 100 < all.length ? String(at + 100) : null });
  });
  const keys = (list: { key: string }[]) => list.map(({ key }) => key);
  const five = await following('long', 'v5');
  expect(five.name).toBe('Long one');
  expect(keys(five.earlier)).toEqual(['v0', 'v1', 'v2']);
  expect([keys(five.items)[0], five.items.length]).toEqual(['v6', 199]);
  // Near its end: nothing else comes, and all before it may.
  const late = await following('long', 'v490');
  expect([late.earlier.length, keys(late.earlier).at(-1), keys(late.items)[0]]).toEqual([200, 'v489', 'v491']);
  // Too far down to look at all of it before.
  const last = await following('long', 'v719');
  expect([last.items, last.earlier]).toEqual([[], []]);
  const mixed = await following('long', 'v5', true);
  expect([mixed.items.length, mixed.earlier, keys(mixed.items).includes('v5')]).toEqual([200, [], false]);
});

it('knows the next episode only within a folder [Q-379]', async () => {
  const video = (key: string, folder: string | null, more = {}) => ({
    key,
    title: key,
    folder,
    hidden: false,
    ...more,
  });
  const pages = [
    [video('one', 'Season 1'), video('hidden', 'Season 1', { hidden: true })],
    [video('two', 'Season 1'), video('three', 'Season 2')],
  ];
  const lists: Record<string, string | null> = { show: 'drive_folder', songs: 'youtube_playlist', mine: null };
  const sees = (names: string[]) =>
    vi.stubGlobal('fetch', async (path: string) => {
      const { pathname, searchParams } = new URL(path, 'https://sang.test');
      if (pathname !== '/api/videos')
        return Response.json({ playlists: names.map((id) => ({ id, name: id, mine: true, follows: lists[id] })) });
      expect(searchParams.get('in')).toBe('show');
      const at = Number(searchParams.get('cursor') ?? 0);
      return Response.json({ videos: pages[at], next: at + 1 < pages.length ? String(at + 1) : null });
    });
  sees(['songs', 'mine', 'show']);
  expect(await nextEpisode('one')).toEqual({ key: 'two', title: 'two' });
  expect(await nextEpisode('two')).toBeNull();
  expect(await nextEpisode('three')).toBeNull();
  sees(['songs', 'mine']);
  expect(await nextEpisode('one')).toBeNull();
});
