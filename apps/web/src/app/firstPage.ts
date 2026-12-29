import { pageIsUp } from '@/ui';
import { queryClient } from './queries.ts';
import { router } from './router.tsx';

/** The code of the page that was asked for comes while the server says who is here, not after it. */
export function fetchFirstPage() {
  const [matched] = router.getMatchedRoutes(window.location.pathname);
  for (const route of matched) void router.loadRouteChunk(route);
}

/** Says when the first page is up: it has what it shows, not only its code. What can wait is fetched after that. */
export function watchFirstPage() {
  const stopWaiting = router.subscribe('onRendered', () => {
    stopWaiting();
    const look = () => {
      if (queryClient.isFetching()) return;
      stop();
      pageIsUp();
    };
    const stop = queryClient.getQueryCache().subscribe(look);
    // By then the page has asked for what it needs.
    requestAnimationFrame(look);
  });
}
