import { createStore } from '@sang/kit';
import { useEffect, useSyncExternalStore } from 'react';
import { native } from '@/app/native.ts';

/** How a room lies in the window.
    `upright`: a phone or a small window: film, name, chat, from top to bottom.
    `side`: a phone on its side, or fullscreen on anything wide: only the film, a window beside it when asked for.
    `tall`: fullscreen on an upright phone: only the film, in the middle.
    `wide`: a laptop: the film, with the chat in a card beside it. */
export type RoomLayout = 'upright' | 'side' | 'tall' | 'wide';

const WIDE = '(min-width: 1000px) and (min-height: 560px)';
const FLAT = '(orientation: landscape) and (max-height: 559px)';
const LYING = '(orientation: landscape)';

/** Only the film, on all of the screen. Also where the browser can't do that itself, or it isn't a browser. */
export const filled = createStore(false);

export function layoutNow(): RoomLayout {
  const is = (query: string) => matchMedia(query).matches;
  if (filled.get() || document.fullscreenElement) return is(LYING) ? 'side' : 'tall';
  if (is(WIDE)) return 'wide';
  return is(FLAT) ? 'side' : 'upright';
}
function listen(tell: () => void) {
  const queries = [WIDE, FLAT, LYING].map((query) => matchMedia(query));
  for (const query of queries) query.addEventListener('change', tell);
  const changed = () => {
    if (!document.fullscreenElement) filled.set(false); // left with Escape, or the phone's own gesture
    tell();
  };
  document.addEventListener('fullscreenchange', changed);
  const off = filled.subscribe(tell);
  return () => {
    off();
    for (const query of queries) query.removeEventListener('change', tell);
    document.removeEventListener('fullscreenchange', changed);
  };
}
export const useRoomLayout = (): RoomLayout => useSyncExternalStore(listen, layoutNow);

/** In the app a phone on its side shows only the film: its clock and battery would lie on the picture and the circles.
    A browser puts its bars away only after a press. */
export function useWholeGlass(on: boolean) {
  useEffect(() => {
    const phone = native();
    if (!on || !phone.app) return;
    phone.fullscreen(true).catch(() => {});
    return () => void phone.fullscreen(filled.get()).catch(() => {});
  }, [on]);
}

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
