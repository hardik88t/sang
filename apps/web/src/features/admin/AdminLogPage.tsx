import { routes } from '@sang/protocol';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { AdminLog } from '@/screens/admin/Log.tsx';
import { dayOf, didWhat, timeOf } from './words.ts';

const { log } = routes.admin;

/** /admin/log. Owner: the sign-in thread. */
export function AdminLogPage() {
  const query = useInfiniteQuery({
    queryKey: [log.path],
    queryFn: ({ pageParam, signal }) => api(log, pageParam === null ? {} : { before: pageParam }, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next,
    // Somebody opens this to see what just happened.
    staleTime: 0,
    select: ({ pages }) =>
      pages.flatMap(({ entries }) =>
        entries.map((entry) => ({
          id: String(entry.id),
          who: entry.by,
          did: didWhat(entry),
          when: timeOf(entry.at),
          day: dayOf(entry.at, Date.now()),
        })),
      ),
  });
  const of = loaded(query);
  if (of.state !== 'ready') return <AdminLog of={of} />;
  const more = query.hasNextPage ? { more: () => void query.fetchNextPage() } : {};
  return <AdminLog of={{ state: 'ready', data: { lines: of.data, loadingMore: query.isFetchingNextPage, ...more } }} />;
}
