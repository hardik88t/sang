import { routes } from '@sang/protocol';
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError, ask } from './api.ts';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // Something got through, so what couldn't is asked for once more. The rooms are asked for all the time: a page that
    // said Sang can't be reached comes back by itself.
    onSuccess: () =>
      void queryClient.refetchQueries({
        predicate: ({ state: { error, fetchStatus } }) =>
          fetchStatus === 'idle' && error instanceof ApiError && error.code === 'offline',
        type: 'active',
      }),
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      // A "no" stays a no. An outage may pass.
      retry: (tries, error) =>
        tries < 2 && error instanceof ApiError && (error.code === 'offline' || error.code === 'broken'),
    },
  },
});

/** Who is here and what this Sang can do. */
export const meQuery = { ...ask(routes.auth.me, {}), staleTime: 5 * 60_000 };

/** The rooms someone sees. Here because the first page asks for them before its code is there.
    Who is inside changes all the time, so every page that shows them asks again; the two seconds are for that first page. */
export const roomsQuery = { ...ask(routes.rooms.list, {}), staleTime: 2_000, refetchInterval: 15_000 };
