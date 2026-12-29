import type { CastState } from '@sang/bridge';
import type { NativeCast } from '@sang/bridge/web';
import { createStore } from '@sang/kit';
import { expect, it } from 'vitest';
import { createAppTv } from '../../src/features/cast/app.ts';

const film = { id: 'one', url: 'https://films.example/one.mkv', type: 'video/x-matroska', title: 'One', pos: 30 };

function phone() {
  const state = createStore<CastState>({ state: 'none' });
  const told: unknown[] = [];
  const cast: NativeCast = {
    state,
    pick: async () => state.set({ state: 'on', tv: 'Living room' }),
    stop: async () => state.set({ state: 'available' }),
    load: async (what) => void told.push(what),
    control: async (what) => void told.push(what),
  };
  let now = 1_000_000;
  return { state, told, tv: createAppTv(cast, () => now), later: (ms: number) => (now += ms) };
}

it('is there once the phone found one, and has a name once it was picked', async () => {
  const { state, tv } = phone();
  expect(tv.state.get()).toEqual({ ready: true, found: false, name: null });
  state.set({ state: 'available' });
  expect(tv.state.get().found).toBe(true);
  expect(await tv.choose()).toBe(true);
  expect(tv.state.get().name).toBe('Living room');
});

it('counts on from the moment the TV last spoke', async () => {
  const { state, tv, told, later } = phone();
  await tv.choose();
  expect(tv.now()).toBeNull();
  await tv.load({ ...film, play: true });
  expect(told[0]).toMatchObject({ url: film.url, mime: 'video/mp4', at: 30, playing: true });
  state.set({ state: 'on', tv: 'Living room', playing: true, at: 30, atWall: 1_000_000, rate: 1 });
  later(2_000);
  expect(tv.now()).toMatchObject({ state: 'PLAYING', time: 32 });
  state.set({ state: 'on', loading: true, playing: true, at: 32, atWall: 1_002_000 });
  later(2_000);
  expect(tv.now()).toMatchObject({ state: 'BUFFERING', time: 32 });
  tv.tell({ do: 'seek', to: 60 });
  expect(told.at(-1)).toEqual({ do: 'seek', to: 60 });
});

it('knows the end, and a film the TV can’t play', async () => {
  const { state, tv } = phone();
  await tv.choose();
  await tv.load({ ...film, play: true });
  state.set({ state: 'on', ended: true });
  expect(tv.now()).toMatchObject({ state: 'IDLE', idleReason: 'FINISHED' });
  state.set({ state: 'on', failed: true });
  expect(tv.now()).toMatchObject({ state: 'IDLE', idleReason: 'ERROR' });
});
