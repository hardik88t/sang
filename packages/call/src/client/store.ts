// The smallest store React's useSyncExternalStore can read.
export interface Store<T> {
  get(): T;
  subscribe(fn: () => void): () => void;
}

export interface WritableStore<T> extends Store<T> {
  set(next: T): void;
}

export function createStore<T>(first: T, same: (a: T, b: T) => boolean = Object.is): WritableStore<T> {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    set(next) {
      if (same(value, next)) return;
      value = next;
      for (const fn of [...listeners]) fn();
    },
  };
}

/** The same fields with the same values. */
export function alike<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
}
