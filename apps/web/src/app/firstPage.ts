import { pageIsUp } from '@/ui';
import { queryClient } from './queries.ts';

/**
 * What the first page shows is asked for before anyone knows who is here (vite/firstLoad.ts). To someone who isn't
 * signed in the server says no, and the browser keeps that for whoever asks for the same next: this page, once they are.
 * Asking here uses it up.
 */
export function dropFirstAnswers() {
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[as="fetch"]:not([href="/api/me"])')) {
    fetch(link.href).catch(() => {});
    link.remove();
  }
}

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
