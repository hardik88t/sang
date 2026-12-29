import { pageIsUp } from '@/ui';
import { queryClient } from './queries.ts';

/** Says when the first page is up: it is drawn, with what it shows. What can wait is fetched after that. */
export function watchFirstPage(app: HTMLElement) {
  const look = () => {
    if (!app.childElementCount || queryClient.isFetching()) return;
    draws.disconnect();
    stopAsking();
    pageIsUp();
  };
  // A page asks for what it shows right after it is drawn, so it is looked at a moment later.
  const lookSoon = () => requestAnimationFrame(() => setTimeout(look));
  const draws = new MutationObserver(lookSoon);
  draws.observe(app, { childList: true, subtree: true });
  const stopAsking = queryClient.getQueryCache().subscribe(lookSoon);
}
