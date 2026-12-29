import { createStore, type Readable, shallowEqual } from '@sang/kit';

/** A store of several fields that change a few at a time. */
export interface Fields<T> extends Readable<T> {
  /** Changes these fields. Nobody hears of it when they are all the same as before. */
  set(some: Partial<T>): void;
}

export function createFields<T extends object>(first: T): Fields<T> {
  const store = createStore(first, shallowEqual);
  return { get: store.get, subscribe: store.subscribe, set: (some) => store.set({ ...store.get(), ...some }) };
}
