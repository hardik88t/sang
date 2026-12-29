import type { UseQueryResult } from '@tanstack/react-query';
import type { Loaded } from '@/ui';
import { ApiError } from './api.ts';

type Asked<T> = Pick<
  UseQueryResult<T>,
  'data' | 'error' | 'failureReason' | 'errorUpdateCount' | 'fetchStatus' | 'isFetching'
> & { refetch: () => unknown };

const noAnswer = (error: unknown) => error instanceof ApiError && error.code === 'offline';

/** What went wrong last, by `refetch`: every `useQuery` has one of its own, and it stays the same. */
const last = new WeakMap<() => unknown, Error>();

/** A query that's asked again forgets its error. A page goes on saying it until there is an answer: without this, grey
    shapes take the place of the words and "Try again" for as long as it's asked. */
function wrong<T>(query: Asked<T>): Error | null {
  if (query.error) last.set(query.refetch, query.error);
  return query.error ?? (query.errorUpdateCount ? (last.get(query.refetch) ?? null) : null);
}

/** A query as a page shows it. What is known already stays in sight while it is asked for again. */
export function loaded<T>(query: Asked<T>): Loaded<T> {
  if (query.data !== undefined) return { state: 'ready', data: query.data };
  const error = wrong(query);
  if (query.fetchStatus === 'paused' || (noAnswer(error) && !navigator.onLine)) return { state: 'offline' };
  if (error)
    return {
      state: 'failed',
      retry: () => void query.refetch(),
      busy: query.isFetching,
      ...(error instanceof ApiError && !noAnswer(error) ? { text: error.message } : {}),
    };
  return { state: 'loading', tried: noAnswer(query.failureReason) };
}

/** What a page shows of an answer. Until there is one, the page says what it's waiting for. */
export const shown = <T, V>(of: Loaded<T>, show: (data: T) => V): Loaded<V> =>
  of.state === 'ready' ? { ...of, data: show(of.data) } : of;

/** The same for something that may not be there: `gone` is an answer too. */
export function orNone<T>(query: Asked<T>): Loaded<T | null> {
  const error = query.data === undefined && wrong(query);
  return error instanceof ApiError && error.code === 'gone' ? { state: 'ready', data: null } : loaded(query);
}
