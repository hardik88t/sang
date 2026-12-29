// Where the call's circles stand, and how big they are. A circle nobody has moved
// hangs in a row from the film's top right corner. Moved or resized once, it keeps
// its place: the centre as a share of the window, on this device, for that person.

export const SMALLEST = 48;
export const LARGEST = 180;
const EDGE = 6; // never closer to the window's edge
const GAP = 10;
const INSET = 12; // the row, from the film's corner

export interface Place {
  x: number;
  y: number;
  d: number;
}
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Size {
  w: number;
  h: number;
}
export interface Spot {
  cx: number;
  cy: number;
  d: number;
  overFilm: boolean;
}

const between = (low: number, n: number, high: number) => Math.max(low, Math.min(high, n));

export const diameter = (d: number) => between(SMALLEST, d, LARGEST);
export const usualDiameter = ({ w, h }: Size) => Math.round(between(60, 0.14 * Math.min(w, h), 96));

/** A dragged centre, as it's kept. */
export const shareOf = (cx: number, cy: number, win: Size) => ({
  x: between(0.02, cx / Math.max(1, win.w), 0.98),
  y: between(0.02, cy / Math.max(1, win.h), 0.98),
});

/** On a phone the film's corner is where every other page has its buttons. */
const isPhone = ({ w }: Size) => w < 640;

/**
 * The place of each circle. `corner`: the film's box when it last was full size, which
 * the row hangs from. `film`: its box now, or null in the mini player. `small`: that one's box.
 * On a phone the row lies along the small film, on the side where there is more of the page.
 */
export function spots(
  places: readonly (Place | null)[],
  win: Size,
  corner: Box | null,
  film: Box | null,
  small: Box | null = null,
): Spot[] {
  const usual = usualDiameter(win);
  const beside = small && isPhone(win) ? small : null;
  const right = beside ? win.w - EDGE : (corner ? corner.right : win.w) - INSET;
  const isLow = beside !== null && beside.top + beside.bottom > win.h;
  const top = beside ? (isLow ? beside.top - GAP - usual : beside.bottom + GAP) : (corner ? corner.top : 0) + INSET;
  return places.map((place, i) => {
    const d = place?.d ?? usual;
    // Every circle keeps its turn in the row, moved away or not, so moving one
    // never moves another.
    const turn = places.length - 1 - i;
    const cx = place ? place.x * win.w : right - turn * (usual + GAP) - d / 2;
    const cy = place ? place.y * win.h : top + d / 2;
    return within({ cx, cy, d }, win, film);
  });
}

/** In the app's small window, where nobody can move them: a row along the film's top, or without a film as big as fits. */
export function smallSpots(count: number, win: Size, over: 'film' | 'faces'): Spot[] {
  const gap = over === 'film' ? 4 : 8;
  const size = (columns: number) => Math.min((win.w - gap) / columns, (win.h - gap) / Math.ceil(count / columns)) - gap;
  let columns = count;
  if (over === 'faces') for (let n = 1; n < count; n++) if (size(n) > size(columns)) columns = n;
  const d = Math.floor(over === 'film' ? Math.min(size(count), 0.34 * win.h) : size(columns));
  const step = d + gap;
  const rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    // The last row may be shorter, and lies in the middle.
    const inRow = Math.min(columns, count - row * columns);
    const left = over === 'film' ? win.w - gap / 2 - inRow * step : (win.w - inRow * step) / 2;
    const top = over === 'film' ? gap / 2 : (win.h - rows * step) / 2;
    const at = { cx: left + step * ((i % columns) + 0.5), cy: top + step * (row + 0.5) };
    return { ...at, d, overFilm: over === 'film' };
  });
}

export function within({ cx, cy, d }: { cx: number; cy: number; d: number }, win: Size, film: Box | null): Spot {
  const r = d / 2 + EDGE;
  const x = Math.max(r, Math.min(win.w - r, cx));
  const y = Math.max(r, Math.min(win.h - r, cy));
  return {
    cx: x,
    cy: y,
    d,
    overFilm: Boolean(film && x > film.left && x < film.right && y > film.top && y < film.bottom),
  };
}

/** Whose place it is. Two devices of one person in the call each have their own. */
export function placeKeys(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n === 1 ? `u:${name}` : `u:${name}:${n}`;
  });
}

/** The name today's Sang uses, so the circles stay where people have put them. */
const KEY = 'wp-bubble:';
const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function readPlace(key: string): Place | null {
  try {
    const { x, y, d } = JSON.parse(localStorage.getItem(KEY + key) ?? '{}') as Partial<Place>;
    if (!isNumber(x) || !isNumber(y) || !isNumber(d)) return null;
    return { x, y, d: diameter(d) };
  } catch {
    return null;
  }
}

export function keepPlace(key: string, place: Place): void {
  try {
    localStorage.setItem(KEY + key, JSON.stringify(place));
  } catch {
    /* private mode: until the page closes */
  }
}
