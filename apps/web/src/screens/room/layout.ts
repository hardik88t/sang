import { useEffect, useSyncExternalStore } from 'react';

/** How a room lies in the window.
    `upright`: a phone or a small window: film, name, chat, from top to bottom.
    `side`: a phone on its side, or fullscreen on anything wide: only the film, a window beside it when asked for.
    `tall`: fullscreen on an upright phone: only the film, in the middle.
    `wide`: a laptop: the film, with the chat in a card beside it. */
export type RoomLayout = 'upright' | 'side' | 'tall' | 'wide';

const WIDE = '(min-width: 1000px) and (min-height: 560px)';
const FLAT = '(orientation: landscape) and (max-height: 559px)';
const LYING = '(orientation: landscape)';

function now(): RoomLayout {
  const is = (query: string) => matchMedia(query).matches;
  if (document.fullscreenElement) return is(LYING) ? 'side' : 'tall';
  if (is(WIDE)) return 'wide';
  return is(FLAT) ? 'side' : 'upright';
}
function listen(tell: () => void) {
  const queries = [WIDE, FLAT, LYING].map((query) => matchMedia(query));
  for (const query of queries) query.addEventListener('change', tell);
  document.addEventListener('fullscreenchange', tell);
  return () => {
    for (const query of queries) query.removeEventListener('change', tell);
    document.removeEventListener('fullscreenchange', tell);
  };
}
export const useRoomLayout = (): RoomLayout => useSyncExternalStore(listen, now);

/** `--app-h`: the height that is really there. A phone's keyboard lies over the page without telling CSS. */
export function useAppHeight(on: boolean) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!on || !view) return;
    const root = document.documentElement;
    const fit = () => {
      root.style.setProperty('--app-h', `${Math.round(view.height)}px`);
      // The browser scrolls the page to show the text box; the room has nothing to scroll to.
      if (window.scrollY && window.innerWidth < 1000) window.scrollTo(0, 0);
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      root.style.removeProperty('--app-h');
    };
  }, [on]);
}
