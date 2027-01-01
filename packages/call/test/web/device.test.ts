import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Device, DeviceError } from '../../src/web/device.ts';
import { Track } from './browser.ts';

const asTrack = (t: Track) => t as unknown as MediaStreamTrack;

function setUp(rests = false) {
  const tracks: Track[] = [];
  const state = { setup: 'one', fail: null as Error | null, changes: 0, rests: [] as boolean[] };
  const device: Device = new Device({
    setup: async () => state.setup,
    open: async () => {
      await new Promise((r) => {
        setTimeout(r, 100);
      });
      if (state.fail) throw state.fail;
      const t = new Track();
      tracks.push(t);
      const rest = (on: boolean) => void state.rests.push(on);
      return { track: asTrack(t), raw: asTrack(t), close: () => {}, ...(rests ? { rest } : {}) };
    },
    onChange: () => {
      state.changes++;
    },
  });
  return { device, tracks, state, open: () => tracks.filter((t) => !t.stopped).length };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('a mic or camera', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ends up as it was last asked, however fast that changes', async () => {
    const { device, tracks, open } = setUp();
    const first = device.set(true);
    expect(device.opening).toBe(true);
    void device.set(false);
    await pass(100);
    expect([await first, open(), device.opening]).toEqual([false, 0, false]);
    // Off, on, off, on while the first is opening: one is open in the end.
    for (const on of [true, false, true]) void device.set(on);
    await pass(500);
    expect([open(), device.live]).toEqual([1, true]);
    expect(tracks.length).toBeLessThanOrEqual(3);
  });

  it('can be used again after being turned off when it already was', async () => {
    const { device } = setUp();
    await device.set(false);
    const on = device.set(true);
    await pass(100);
    expect(await on).toBe(true);
  });

  it('opens again for another setting, and only then; the old one closes first', async () => {
    const { device, tracks, state, open } = setUp();
    void device.set(true);
    await pass(100);
    await device.refresh();
    expect(tracks).toHaveLength(1);
    state.setup = 'two';
    void device.refresh();
    await pass(50);
    expect(open()).toBe(0);
    await pass(50);
    expect([tracks.length, open()]).toEqual([2, 1]);
    // A muted mic reads it when it's next on.
    await device.set(false);
    state.setup = 'three';
    await device.refresh();
    expect(tracks).toHaveLength(2);
  });

  it('says why it can’t be had', async () => {
    const { device, state } = setUp();
    state.fail = new DeviceError('No microphone found');
    const on = device.set(true);
    await pass(100);
    expect([await on, device.error, device.opening]).toEqual([false, 'No microphone found', false]);
  });

  it('one taken away is opened again once; taken again at once, it stays off', async () => {
    const { device, tracks, open } = setUp();
    void device.set(true);
    await pass(100);
    tracks[0]?.onended?.();
    expect(device.live).toBe(false);
    await pass(500);
    expect([tracks.length, open(), device.live]).toEqual([2, 1, true]);
    tracks[1]?.onended?.();
    await pass(1_000);
    expect([tracks.length, open(), device.live, device.opening]).toEqual([2, 0, false, false]);
  });

  it('held by the system for a call isn’t live, and is again after', async () => {
    const { device, tracks, state } = setUp();
    void device.set(true);
    await pass(100);
    tracks[0]?.onmute?.();
    await pass(500);
    tracks[0]?.onunmute?.(); // a hiccup
    await pass(1_000);
    expect(device.live).toBe(true);
    const before = state.changes;
    tracks[0]?.onmute?.();
    await pass(1_000);
    expect(device.live).toBe(false);
    tracks[0]?.onunmute?.();
    expect(device.live).toBe(true);
    expect(state.changes).toBe(before + 2);
  });

  it('one that rests stays open while it’s off, and closes for good', async () => {
    const { device, tracks, state, open } = setUp(true);
    void device.set(true);
    await pass(100);
    expect(await device.set(false)).toBe(false);
    expect([open(), device.track, device.live, device.opening]).toEqual([1, null, false, false]);
    expect(await device.set(true)).toBe(true);
    expect([tracks.length, device.live, state.rests]).toEqual([1, true, [true, false]]);
    // Off before it was even there again.
    void device.set(false);
    void device.set(true);
    await device.set(false);
    expect([tracks.length, state.rests.at(-1)]).toEqual([1, true]);
    await device.close();
    expect(open()).toBe(0);
    void device.set(true);
    await pass(100);
    expect([tracks.length, device.live]).toEqual([2, true]);
  });

  it('let go of while it opens, and taken away while it rests: nothing opens again', async () => {
    const { device, tracks, open } = setUp(true);
    void device.set(true);
    await pass(50);
    void device.set(false);
    void device.close();
    await pass(500);
    expect([tracks.length, open()]).toEqual([1, 0]);
    void device.set(true);
    await pass(100);
    await device.set(false);
    tracks[1]?.onended?.();
    await pass(1_000);
    expect([tracks.length, device.error, device.opening]).toEqual([2, '', false]);
  });
});
