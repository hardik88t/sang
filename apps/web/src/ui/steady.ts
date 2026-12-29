import { useCallback, useRef } from 'react';

/** The same function at every drawing, which does what the newest one does. For what many rows are given: they aren't
    drawn again because of it. */
export function useSteady<A extends unknown[], R>(does: (...args: A) => R): (...args: A) => R {
  const latest = useRef(does);
  latest.current = does;
  return useCallback((...args: A) => latest.current(...args), []);
}
