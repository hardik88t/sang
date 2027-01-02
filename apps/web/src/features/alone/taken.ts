import type { Taken } from '../queue/bring.ts';
import { forgetKept, KEPT } from './kept.ts';

// What was on when the page closed, so that one that loads again goes on at the same second with the same queue.
// In this tab only: another one is another film.

export function readKept(): Taken | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Taken | null;
  } catch {
    return null;
  }
}
export function writeKept(kept: Taken | null) {
  if (!kept) return forgetKept();
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(kept));
  } catch {} // a browser that keeps nothing
}
