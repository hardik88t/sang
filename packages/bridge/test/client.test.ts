import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { connect, NativeFailure, type Port } from '../src/index.ts';

function app(answer: (message: { id: number; call: string; args: unknown }) => unknown) {
  const port: Port = {
    onmessage: null,
    postMessage(text) {
      const reply = answer(JSON.parse(text));
      if (reply !== undefined) queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(reply) }));
    },
  };
  return { port, say: (message: unknown) => port.onmessage?.({ data: JSON.stringify(message) }) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('a call gets its own answer', async () => {
  const { port } = app(({ id, call, args }) => ({
    v: 1,
    id,
    ok: true,
    value: { entered: call === 'pip.enter' && !!args },
  }));
  await expect(connect(port).call('pip.enter', {})).resolves.toEqual({ entered: true });
});

test('a refusal keeps its reason', async () => {
  const { port } = app(({ id }) => ({ v: 1, id, ok: false, error: { code: 'denied', text: 'mic' } }));
  const asked = connect(port).call('call.start', { title: 'Friday', mic: true, camera: false });
  await expect(asked).rejects.toEqual(new NativeFailure('denied', 'mic'));
});

test('an unreadable answer is a failure, not a surprise later', async () => {
  const { port } = app(({ id }) => ({ v: 1, id, ok: true, value: { entered: 'yes' } }));
  await expect(connect(port).call('pip.enter', {})).rejects.toMatchObject({ code: 'failed' });
});

test('silence ends, but a person may take their time', async () => {
  const { port, say } = app(() => undefined);
  const bridge = connect(port);
  const quick = expect(bridge.call('films.list', {})).rejects.toMatchObject({ code: 'failed' });
  const patient = bridge.call('call.start', { title: '', mic: true, camera: true });
  await vi.advanceTimersByTimeAsync(60_000);
  await quick;
  say({ v: 1, id: 2, ok: true, value: { out: 'speaker', mics: ['phone'], callMode: false } });
  await expect(patient).resolves.toMatchObject({ out: 'speaker' });
});

test('events reach who listens, until they stop', () => {
  const { port, say } = app(() => undefined);
  const heard: unknown[] = [];
  const stop = connect(port).on('open', (data) => heard.push(data.path));
  say({ v: 1, event: 'open', data: { path: '/r/abc' } });
  say({ v: 1, event: 'something-new', data: {} });
  stop();
  say({ v: 1, event: 'open', data: { path: '/r/def' } });
  expect(heard).toEqual(['/r/abc']);
});
