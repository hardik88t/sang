import { useSyncExternalStore } from 'react';

/** Phones get sheets from the bottom, wider screens get windows and pop-ups. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (tell) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', tell);
      return () => m.removeEventListener('change', tell);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
export const useWide = (): boolean => useMedia('(min-width: 768px)');
