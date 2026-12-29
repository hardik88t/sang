// The smallest store React's useSyncExternalStore can read. (packages/kit has the
// shared one once the new base is there.)
export interface Store<T> {
  get(): T;
  subscribe(fn: () => void): () => void;
}

export function createStore<T>(first: T): Store<T> & { set(next: T): void } {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    set(next) {
      if (Object.is(value, next)) return;
      value = next;
      for (const fn of [...listeners]) fn();
    },
  };
}
