import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@/app/api.ts';
import { loaded, orNone } from '@/app/loaded.ts';

beforeEach(() => vi.stubGlobal('navigator', { onLine: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
});

/** A page's question, answered by the test: each time it's asked, `answers` gets one more. */
function asked(retry: number | false = false) {
  const answers: { yes: (value: string) => void; no: (why: Error) => void }[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 0 } } });
  const query = new QueryObserver<string>(client, {
    queryKey: ['one'],
    queryFn: () => new Promise((yes, no) => answers.push({ yes, no })),
  });
  query.subscribe(() => {});
  const now = () => query.getCurrentResult();
  const answer = async (n: number, give: (one: (typeof answers)[number]) => void) => {
    await vi.waitUntil(() => answers[n - 1]);
    give(answers[n - 1] as (typeof answers)[number]);
  };
  return { now, answer };
}
const unreached = new ApiError('offline', 'Sang can’t be reached');

it('goes on saying what went wrong while it is asked again', async () => {
  const { now, answer } = asked();
  expect(loaded(now())).toMatchObject({ state: 'loading', tried: false });
  await answer(1, ({ no }) => no(unreached));
  await vi.waitUntil(() => loaded(now()).state === 'failed');
  expect(loaded(now())).toMatchObject({ busy: false });

  const failed = loaded(now());
  if (failed.state === 'failed') failed.retry();
  expect(loaded(now())).toMatchObject({ state: 'failed', busy: true });
  await answer(2, ({ yes }) => yes('here'));
  await vi.waitUntil(() => loaded(now()).state === 'ready');
});

it('says after the first try that no answer came, though it is still asked', async () => {
  const { now, answer } = asked(1);
  await answer(1, ({ no }) => no(unreached));
  await vi.waitUntil(() => now().failureReason);
  expect(loaded(now())).toEqual({ state: 'loading', tried: true });
});

it('stays gone while it is asked again', async () => {
  const { now, answer } = asked();
  await answer(1, ({ no }) => no(new ApiError('gone', 'There is no such video')));
  await vi.waitUntil(() => orNone(now()).state === 'ready');
  void now().refetch();
  expect(orNone(now())).toEqual({ state: 'ready', data: null });
});

it('waits for the connection when there is none', () => {
  onlineManager.setOnline(false);
  expect(loaded(asked().now())).toEqual({ state: 'offline' });
});
