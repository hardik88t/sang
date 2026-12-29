import type { AudioState } from '@sang/bridge';
import type { Native } from '@sang/bridge/web';
import type { CallSession, Self } from '@sang/call/web';
import { createStore } from '@sang/kit';
import { beforeEach, expect, it, vi } from 'vitest';
import { inEars } from '../src/features/phone/ears.ts';
import { phoneInCall } from '../src/features/phone/inCall.ts';

let said: string[];
let started: () => void;
const self = createStore({ inCall: false, mic: false, cam: false } as Self);
const set = (now: Partial<Self>) => self.update((was) => ({ ...was, ...now }));
const call = {
  self,
  shown: (on: boolean) => said.push(`shown ${on}`),
  leave: () => set({ inCall: false, mic: false, cam: false }),
  toggle: async (what: 'mic' | 'cam') => set({ [what]: !self.get()[what] }),
} as unknown as CallSession;
const heard: Record<string, (value?: unknown) => void> = {};
const listen = (name: string) => (listener: (value?: never) => void) => {
  heard[name] = listener as (value?: unknown) => void;
  return () => delete heard[name];
};
const phone = {
  call: {
    start: (of: unknown) => {
      said.push(`start ${JSON.stringify(of)}`);
      return new Promise<void>((done) => {
        started = done;
      });
    },
    update: async (of: unknown) => void said.push(`update ${JSON.stringify(of)}`),
    end: () => said.push('end'),
    onButton: listen('button'),
  },
  app: { onAway: listen('away'), onResume: listen('resume') },
} as unknown as Native;
const soon = () => vi.waitFor(() => undefined);

beforeEach(() => {
  said = [];
  self.set({ inCall: false, mic: false, cam: false } as Self);
});

it('tells the phone about a call, one thing after the other', async () => {
  const stop = phoneInCall(phone, call, () => 'Friday');
  expect(said).toEqual([]);
  set({ inCall: true });
  set({ mic: true });
  set({ cam: true });
  // Android is still asking the person something.
  expect(said).toEqual(['start {"title":"Friday","mic":false,"camera":false}']);
  started();
  await soon();
  expect(said.slice(1)).toEqual(['update {"mic":true,"camera":true}']);
  heard.button?.({ do: 'leave' });
  await soon();
  expect(said.at(-1)).toBe('end');
  stop();
  expect(said.filter((s) => s === 'end')).toHaveLength(1);
});

it('ends a call that was left while Android was still asking', async () => {
  const stop = phoneInCall(phone, call, () => 'Friday');
  set({ inCall: true });
  call.leave();
  stop();
  started();
  await soon();
  expect(said.at(-1)).toBe('end');
});

it('rests the camera while nobody looks at the app, and brings back only one it turned off', async () => {
  phoneInCall(phone, call, () => 'Friday');
  set({ inCall: true, mic: true, cam: true });
  heard.away?.();
  expect(self.get()).toMatchObject({ mic: true, cam: false });
  heard.resume?.();
  expect(self.get().cam).toBe(true);

  heard.button?.({ do: 'camera' });
  heard.away?.();
  heard.resume?.();
  expect(self.get().cam).toBe(false);
  expect(said.filter((s) => s.startsWith('shown'))).toEqual(['shown false', 'shown true', 'shown false', 'shown true']);
});

it('knows ears from speakers', () => {
  const sound = (out: AudioState['out'], name?: string): AudioState => ({
    out,
    mics: ['phone'],
    callMode: false,
    ...(name ? { name } : {}),
  });
  expect(inEars(null)).toBe(false);
  expect(inEars(sound('speaker'))).toBe(false);
  expect(inEars(sound('wired'))).toBe(true);
  expect(inEars(sound('bluetooth', 'Galaxy Buds2'))).toBe(true);
  expect(inEars(sound('bluetooth', 'JBL Flip 6'))).toBe(false);
});
