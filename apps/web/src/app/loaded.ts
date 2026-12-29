import type { UseQueryResult } from '@tanstack/react-query';
import type { Loaded } from '@/ui';
import { ApiError } from './api.ts';

/** A query as a page shows it. What is known already stays in sight while it is asked for again. */
export function loaded<T>(query: UseQueryResult<T>): Loaded<T> {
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
