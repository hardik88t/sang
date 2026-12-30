import type { ErrorBody, ErrorCode, Route, RouteInput, RouteOutput } from '@sang/protocol';
import { heard, type Phrase, t } from '@sang/words';
import { queryOptions } from '@tanstack/react-query';

/** What went wrong, as the server says it, in this page's language. `offline`: no answer at all. */
export class ApiError extends Error {
  readonly code: ErrorCode | 'offline';
  readonly field: string | undefined;
  /** Seconds to wait. */
  readonly wait: number | undefined;

  constructor(
    code: ErrorCode | 'offline',
    text: string,
    more: { field?: string | undefined; wait?: number | undefined } = {},
  ) {
    super(text);
    this.code = code;
    this.field = more.field;
    this.wait = more.wait;
  }
}

/** Whatever went wrong, as a sentence for the person. */
export const sentence = (error: unknown): string =>
  error instanceof ApiError ? error.message : t('That didn’t work. Try again');

/** Letters in one change that may outlive its page. All that do so at a time share 64 kB; past that a browser refuses. */
const MOST_KEPT_ALIVE = 8_000;

const OFFLINE: Phrase = 'Sang can’t be reached. Check your connection';

/** What a call takes. A route for a piece of a file takes that too. */
type Given<R> = RouteInput<R> & (R extends { bytes: true } ? { body: Blob } : unknown);

/** Calls a route of the contract. The only place in the app that knows an address of the server. */
export async function api<R extends Route>(route: R, input: Given<R>, signal?: AbortSignal): Promise<RouteOutput<R>> {
  const rest: Record<string, unknown> = { ...(input as object) };
  let address = route.path.replaceAll(/:(\w+)/g, (_all, name: string) => {
    const value = String(rest[name]);
    delete rest[name];
    return encodeURIComponent(value);
  });
  const inUrl = route.method === 'GET' || route.method === 'DELETE';
  if (inUrl) {
    const given = Object.entries(rest).filter(([, value]) => value !== undefined && value !== null);
    if (given.length) address += `?${new URLSearchParams(given.map(([name, value]) => [name, String(value)]))}`;
  }

  const body = route.in && !inUrl ? JSON.stringify(rest) : '';

  let answer: Response;
  try {
    answer = await fetch(address, {
      method: route.method,
      ...(route.bytes ? { body: rest.body as Blob } : {}),
      ...(body ? { headers: { 'content-type': 'application/json' }, body } : {}),
      // The page shows a change at once, so it must arrive also when they close the page right after it.
      keepalive: route.method !== 'GET' && !route.bytes && body.length < MOST_KEPT_ALIVE,
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('offline', t(OFFLINE));
  }
  if (answer.status === 204) return undefined as RouteOutput<R>;
  // Anything that isn't JSON didn't come from Sang: a hotel's sign-in page, a proxy, an outage.
  const said = (await answer.json().catch(() => null)) as (RouteOutput<R> & Partial<ErrorBody>) | null;
  if (answer.ok && said) return said;
  const error = said?.error;
  throw error ? new ApiError(error.code, heard(error.text), error) : new ApiError('offline', t(OFFLINE));
}

/**
 * The same call as a query: `useQuery(ask(routes.rooms.list, {}))`.
 * Its key starts with the route's path, so `queryClient.invalidateQueries({ queryKey: [routes.rooms.list.path] })` is enough.
 */
export const ask = <R extends Route>(route: R, input: Given<R>) =>
  queryOptions({
    queryKey: [route.path, input] as const,
    queryFn: ({ signal }) => api(route, input, signal),
  });
