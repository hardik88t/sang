import type { UseQueryResult } from '@tanstack/react-query';
import type { Loaded } from '@/ui';
import { ApiError } from './api.ts';

type Asked<T> = Pick<UseQueryResult<T>, 'data' | 'error' | 'fetchStatus' | 'isFetching'> & { refetch: () => unknown };

/** A query as a page shows it. What is known already stays in sight while it is asked for again. */
export function loaded<T>(query: Asked<T>): Loaded<T> {
  if (query.data !== undefined) return { state: 'ready', data: query.data };
  const offline = query.error instanceof ApiError && query.error.code === 'offline';
  if (query.fetchStatus === 'paused' || (offline && !navigator.onLine)) return { state: 'offline' };
  if (query.error)
    return {
      state: 'failed',
      retry: () => void query.refetch(),
      busy: query.isFetching,
      ...(query.error instanceof ApiError && !offline ? { text: query.error.message } : {}),
    };
  return { state: 'loading' };
}

/** What a page shows of an answer. Until there is one, the page says what it's waiting for. */
export const shown = <T, V>(of: Loaded<T>, show: (data: T) => V): Loaded<V> =>
  of.state === 'ready' ? { ...of, data: show(of.data) } : of;

/** The same for something that may not be there: `gone` is an answer too. */
export const orNone = <T>(query: Asked<T>): Loaded<T | null> =>
  query.error instanceof ApiError && query.error.code === 'gone' ? { state: 'ready', data: null } : loaded(query);
