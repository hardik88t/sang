import { expect, test, vi } from 'vitest';
import type { Bridge } from '../src/client.ts';
import type { EventName } from '../src/contract.ts';
import { appNative } from '../src/web/native.ts';

function fakeApp(can: string[]) {
  const asked: string[] = [];
  const listeners = new Map<string, (data: never) => void>();
  const values: Record<string, unknown> = {
    'app.hello': { bridge: 1, app: '2026.12.29', code: 1, webview: '143', sdk: 36, can },
    'cast.state': { state: 'available' },
    'films.open': { url: 'http://127.0.0.1:1/x/y' },
  };
  const bridge = {
    call: (name: string) => {
      asked.push(name);
      return name in values ? Promise.resolve(values[name]) : Promise.reject(new Error(`no ${name}`));
    },
    on: (name: EventName, listener: (data: never) => void) => {
      listeners.set(name, listener);
      return () => listeners.delete(name);
    },
  } as unknown as Bridge;
  return { bridge, asked, say: (name: EventName, data: unknown) => listeners.get(name)?.(data as never) };
}

test('what the app cannot do is not there', async () => {
  const native = await appNative(fakeApp(['share', 'something-new']).bridge);
  expect(native.app?.version).toBe('2026.12.29');
  expect([native.pip, native.films, native.cast, native.update]).toEqual([null, null, null, null]);
});

test('what it can do is, and its news reaches the page', async () => {
  const { bridge, say } = fakeApp(['cast', 'save-films', 'pip-room']);
  const native = await appNative(bridge);
  expect(native.cast?.state.get()).toEqual({ state: 'available' });
  expect(await native.films?.open({ key: 'k', version: '1' })).toBe('http://127.0.0.1:1/x/y');
  const seen = vi.fn();
  native.pip?.state.subscribe(seen);
  say('pip', { on: true, w: 240, h: 100 });
  expect(seen).toHaveBeenCalledOnce();
  expect(native.pip?.state.get().on).toBe(true);
});

test('a wish that fails is noted, not thrown', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const native = await appNative(fakeApp([]).bridge);
  native.keepOn(true);
  await vi.waitFor(() => expect(warned).toHaveBeenCalledOnce());
  warned.mockRestore();
});
