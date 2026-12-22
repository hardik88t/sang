import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomMedia, RoomState } from '@sang/core';
import { api } from '../api';
import { carryMessages, carryTo, soloSnapshot, SoloSocket, takeCarried } from '../soloRoom';

type Msg = Record<string, unknown>;
const tick = () => new Promise((r) => setTimeout(r, 0));
const media = (title: string): RoomMedia => ({ kind: 'direct', title, src: `https://a.test/${title}` });

let ws: SoloSocket;
let state: RoomState;
const send = async (msg: Msg) => { ws.send(JSON.stringify(msg)); await tick(); await tick(); };

beforeEach(async () => {
  vi.spyOn(api, 'play').mockImplementation(async ({ movie, link }) => ({ movie: movie || `url:${link}`, media: media((movie || link)!), pos: 0 }));
  ws = new SoloSocket();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.type === 'state') state = m; };
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', name: 'You' }));
  await tick();
});
afterEach(() => { ws.close(); vi.restoreAllMocks(); });

describe('watching solo', () => {
  it('plays a pick from its second and counts nobody else', async () => {
    await send({ type: 'select', movie: 'A', play: true, pos: 40 });
    expect(state.movie).toBe('A');
    expect(state.running).toBe(true);
    expect(state.pos).toBeGreaterThanOrEqual(40);
    expect(state.users).toHaveLength(1);
  });

  it('goes through its queue, once per ended film', async () => {
    await send({ type: 'select', movie: 'A', play: true });
    await send({ type: 'queue-list', name: 'Clips', items: [{ movie: 'B', title: 'B' }, { url: 'https://a.test/c', title: 'C' }] });
    await send({ type: 'queue-move', from: 1, to: 0 });
    expect(state.queue?.map((q) => q.title)).toEqual(['C', 'B']);
    await send({ type: 'queue-play-next', after: 'A' });
    await send({ type: 'queue-play-next', after: 'A' });
    expect(state.movie).toBe('url:https://a.test/c');
    expect(state.queue?.map((q) => q.title)).toEqual(['B']);
  });

  it('a slow film never replaces a newer pick', async () => {
    let slow: (v: { movie: string; media: RoomMedia; pos: number }) => void = () => {};
    vi.mocked(api.play).mockImplementationOnce(() => new Promise((r) => { slow = r; }));
    await send({ type: 'select', movie: 'Slow' });
    await send({ type: 'select', movie: 'New' });
    slow({ movie: 'Slow', media: media('Slow'), pos: 0 });
    await tick();
    expect(state.movie).toBe('New');
  });

  it('is gone once closed', async () => {
    await send({ type: 'select', movie: 'A' });
    expect(soloSnapshot()?.source.movie).toBe('A');
    ws.close();
    expect(soloSnapshot()).toBeNull();
  });
});

describe('carrying on in a room', () => {
  it('takes the second, paused or playing, the speed and the queue', async () => {
    await send({ type: 'select', movie: `yt:${'x'.repeat(11)}`, play: true, pos: 61 });
    await send({ type: 'pause', pos: 62.5 });
    await send({ type: 'rate', rate: 1.5 });
    await send({ type: 'queue-list', name: 'Clips', items: [{ movie: 'B', title: 'B' }] });
    expect(carryMessages(soloSnapshot()!)).toEqual([
      { type: 'link', url: `https://www.youtube.com/watch?v=${'x'.repeat(11)}`, title: `yt:${'x'.repeat(11)}`, pos: 62.5, play: false },
      { type: 'rate', rate: 1.5 },
      { type: 'queue-list', name: 'Clips', items: [{ title: 'B', movie: 'B' }] },
    ]);
  });

  it('is for that room only, once', async () => {
    await send({ type: 'select', movie: 'A', play: true });
    const at = soloSnapshot()!;
    carryTo('porch', at);
    expect(takeCarried('kitchen')).toEqual([]);
    carryTo('porch', at);
    expect(takeCarried('porch')[0]).toMatchObject({ type: 'select', movie: 'A', play: true });
    expect(takeCarried('porch')).toEqual([]);
  });
});
