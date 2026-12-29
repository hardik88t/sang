// A value the page can watch. It fits React's useSyncExternalStore as it is:
// get() gives the same object until something in it changes.
export interface Store<T> {
  get(): T;
  subscribe(fn: () => void): () => void;
}
export interface OwnStore<T> extends Store<T> {
  /** Changes these fields. Nobody hears of it when they're all the same as before. */
  set(patch: Partial<T>): void;
}

export function createStore<T extends object>(first: T): OwnStore<T> {
  let now = first;
  const watchers = new Set<() => void>();
  return {
    get: () => now,
    subscribe(fn) {
      watchers.add(fn);
      return () => { watchers.delete(fn); };
    },
    set(patch) {
      const keys = Object.keys(patch) as Array<keyof T>;
      if (keys.every((k) => Object.is(now[k], patch[k]))) return;
      now = { ...now, ...patch };
      for (const fn of [...watchers]) fn();
    },
  };
}
