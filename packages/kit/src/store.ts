/** A value that can be watched. The page reads it with `useStore` (apps/web/src/app/useStore.ts). */
export interface Readable<T> {
  get(): T;
  /** Called after each change, never at once. Returns the way to stop. */
  subscribe(listener: () => void): () => void;
}

export interface Store<T> extends Readable<T> {
  set(next: T): void;
  update(change: (now: T) => T): void;
}

export function createStore<T>(first: T, same: (a: T, b: T) => boolean = Object.is): Store<T> {
  let value = first;
  const listeners = new Set<() => void>();
  const store: Store<T> = {
    get: () => value,
    set(next) {
      if (same(value, next)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    update: (change) => store.set(change(value)),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return store;
}

type Values<S extends readonly Readable<unknown>[]> = { [K in keyof S]: S[K] extends Readable<infer V> ? V : never };

/** A value worked out from other stores. It listens to them only while someone listens to it. */
export function derive<const S extends readonly Readable<unknown>[], T>(
  from: S,
  make: (...values: Values<S>) => T,
  same: (a: T, b: T) => boolean = Object.is,
): Readable<T> {
  const read = () => make(...(from.map((s) => s.get()) as Values<S>));
  const listeners = new Set<() => void>();
  let stops: (() => void)[] = [];
  let last: { value: T } | null = null;

  // Reads again, and keeps the old value when nothing changed, so that a listener comparing by identity stays still.
  const current = (): T => {
    const next = read();
    if (last && same(last.value, next)) return last.value;
    last = { value: next };
    return next;
  };
  const changed = () => {
    const before = last;
    current();
    if (last !== before) for (const listener of [...listeners]) listener();
  };

  return {
    get: current,
    subscribe(listener) {
      if (listeners.size === 0) {
        current();
        stops = from.map((s) => s.subscribe(changed));
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        for (const stop of stops) stop();
        stops = [];
      };
    },
  };
}

/** Same keys, same values, one level deep. */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && Object.is(a[k], b[k]));
}
