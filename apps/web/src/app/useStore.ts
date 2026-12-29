import type { Readable } from '@sang/kit';
import { useRef, useSyncExternalStore } from 'react';

/** Reads a store. The component draws again when the value changes. */
export function useStore<T>(store: Readable<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Reads a part of a store: draws again only when that part changes. */
export function useSelect<T, S>(
  store: Readable<T>,
  select: (value: T) => S,
  same: (a: S, b: S) => boolean = Object.is,
): S {
  const last = useRef<{ value: S } | null>(null);
  return useSyncExternalStore(store.subscribe, () => {
    const next = select(store.get());
    if (last.current && same(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  });
}
