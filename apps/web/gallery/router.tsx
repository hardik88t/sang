// A very small router, only for looking at the screens.
// ?state=loading|failed|offline|empty and ?theme=light stay while you click around.
import { useSyncExternalStore } from 'react';
import type { LinkProps } from '@/ui';

const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};
addEventListener('popstate', tell);
export function go(href: string, replace = false) {
  const keep = new URLSearchParams(location.search);
  const to = new URL(href, location.href);
  for (const k of ['state', 'theme', 'mini', 'paused']) if (keep.has(k)) to.searchParams.set(k, keep.get(k) as string);
  if (replace) history.replaceState(history.state, '', to);
  else {
    history.pushState(null, '', to);
    window.scrollTo(0, 0);
  }
  tell();
}
const listen = (tellMe: () => void) => {
  listeners.add(tellMe);
  return () => {
    listeners.delete(tellMe);
  };
};
export const useUrl = () => new URL(useSyncExternalStore(listen, () => location.href));
export const RouterLink = ({ href, onClick, ...rest }: LinkProps) => (
  <a
    href={href}
    onClick={(e) => {
      onClick?.(e);
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || !href.startsWith('/')) return;
      e.preventDefault();
      go(href);
    }}
    {...rest}
  />
);
