import type { AudioState } from '@sang/bridge';
import type { Native } from '@sang/bridge/web';
import type { CallSession, Self } from '@sang/call/web';
import { createStore } from '@sang/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inEars } from '../src/features/phone/ears.ts';
import { headphonesHelp, phoneInCall } from '../src/features/phone/inCall.ts';
import type { Movie } from '../src/features/playback/player/state.ts';
import { showWith } from '../src/ui/toast.tsx';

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

describe('the film that friends hear a second time', () => {
  const echoing: AudioState = { out: 'speaker', mics: ['phone'], callMode: false, echoes: true };
  const audio = createStore<AudioState | null>(null);
  const film = {
    movie: createStore<Pick<Movie, 'stage' | 'on'>>({ stage: 'on', on: 'video' }),
    volume: createStore({ muted: false }),
  };
  const open = () => headphonesHelp({ call: { audio } } as unknown as Native, call, film);
  const TEXT = 'With headphones your friends won’t hear the film twice';

  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (name: string) => kept.get(name) ?? null,
      setItem: (name: string, value: string) => void kept.set(name, value),
    });
    showWith(({ text }) => said.push(text));
    set({ inCall: true, mic: true });
    audio.set(echoing);
    film.movie.set({ stage: 'on', on: 'video' });
    film.volume.set({ muted: false });
  });

  it('is told once on a phone, when the call begins', () => {
    set({ inCall: false, mic: false });
    open();
    expect(said).toEqual([]);
    set({ inCall: true });
    set({ mic: true });
    expect(said).toEqual([TEXT]);
    // Another film, and another room.
    film.movie.set({ stage: 'opening', on: 'none' });
    film.movie.set({ stage: 'on', on: 'app' });
    open();
    expect(said).toEqual([TEXT]);
  });

  it.each<[string, () => void]>([
    ['the phone takes it away itself', () => audio.set({ ...echoing, echoes: false })],
    ['the app is too old to say', () => audio.set({ out: 'speaker', mics: ['phone'], callMode: false })],
    ['it sounds in headphones', () => audio.set({ ...echoing, out: 'bluetooth', name: 'Buds' })],
    ['no film is on', () => film.movie.set({ stage: 'none', on: 'none' })],
    ['the film is on a TV', () => film.movie.set({ stage: 'on', on: 'tv' })],
    ['the film is silent here', () => film.volume.set({ muted: true })],
    ['their mic is off', () => set({ mic: false })],
  ])('isn’t told when %s', (_, so) => {
    so();
    const stop = open();
    expect(said).toEqual([]);
    stop();
  });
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
