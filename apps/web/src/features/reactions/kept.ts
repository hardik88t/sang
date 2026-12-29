import { createStore, type Readable } from '@sang/kit';

/** What a person set on this device, kept between visits and the same in all its tabs. */
export interface Kept<T> extends Readable<T> {
  set(change: Partial<T>): void;
}

/** `read` makes whatever was stored fit: anything missing or odd becomes the usual. */
export function kept<T extends object>(key: string, read: (stored: Record<string, unknown>) => T): Kept<T> {
  const load = () => {
    let stored: unknown;
    try {
      stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    } catch {
      // private mode, or not ours
    }
    return read(typeof stored === 'object' && stored ? (stored as Record<string, unknown>) : {});
  };
  const store = createStore(load());
  globalThis.addEventListener?.('storage', (e) => {
    if (e.key === key || e.key === null) store.set(load());
  });
  return {
    get: store.get,
    subscribe: store.subscribe,
    set(change) {
      const next = { ...store.get(), ...change };
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // until the page closes
      }
      store.set(next);
    },
  };
}

export const oneOf = <T extends string>(options: readonly T[], value: unknown, usual: T): T =>
  options.includes(value as T) ? (value as T) : usual;
export const onOff = (value: unknown, usual: boolean) => (typeof value === 'boolean' ? value : usual);
