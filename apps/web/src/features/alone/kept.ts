import type { Taken } from '../queue/bring.ts';

const NAME = 'sang:alone';

// What was on when the page closed, so that one that loads again goes on at the same second with the same queue.
// In this tab only: another one is another film.

export function readKept(): Taken | null {
  try {
    return JSON.parse(sessionStorage.getItem(NAME) ?? 'null') as Taken | null;
  } catch {
    return null;
  }
}
export function writeKept(kept: Taken | null) {
  try {
    if (kept) sessionStorage.setItem(NAME, JSON.stringify(kept));
    else sessionStorage.removeItem(NAME);
  } catch {} // a browser that keeps nothing
}
