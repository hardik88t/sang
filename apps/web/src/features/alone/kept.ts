/** What was on when the page closed: see taken.ts. This much of it every page has, for when someone signs out. */
export const KEPT = 'sang:alone';

export function forgetKept() {
  try {
    sessionStorage.removeItem(KEPT);
  } catch {} // a browser that keeps nothing
}
