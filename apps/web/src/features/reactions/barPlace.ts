// Where the reactions bar stands over the film: on one of three edges, or floating.
// A floating one is kept as a share of the room it has, so it is always all in the
// picture, on any screen.

export type BarEdge = 'left' | 'right' | 'bottom';
export type BarPlace = { side: BarEdge } | { side: 'float'; x: number; y: number };
export interface Size { w: number; h: number }

const EDGE = 8;                     // a floating bar never closer to the film's edge
/** How near an edge the handle must be let go to attach it there. */
const NEAR_LEFT = 52;
const NEAR_RIGHT = 108;
const NEAR_BOTTOM = 96;

const between = (low: number, n: number, high: number) => Math.max(low, Math.min(Math.max(low, high), n));

export function readPlace(stored: unknown): BarPlace {
  const { side, x, y } = (stored ?? {}) as { side?: unknown; x?: unknown; y?: unknown };
  if (side === 'left' || side === 'bottom') return { side };
  if (side === 'float' && typeof x === 'number' && typeof y === 'number' && x >= 0 && x <= 1 && y >= 0 && y <= 1) return { side, x, y };
  return { side: 'right' };
}

/** The edge it would attach to, its top left corner dragged to here. */
export function edgeAt(x: number, y: number, film: Size): BarEdge | null {
  if (x < NEAR_LEFT) return 'left';
  if (x > film.w - NEAR_RIGHT) return 'right';
  return y > film.h - NEAR_BOTTOM ? 'bottom' : null;
}

/** Its top left corner, all of it in the picture. */
export const inside = (x: number, y: number, bar: Size, film: Size) =>
  ({ x: between(EDGE, x, film.w - bar.w - EDGE), y: between(EDGE, y, film.h - bar.h - EDGE) });

export function shareOf(x: number, y: number, bar: Size, film: Size): BarPlace {
  const share = (at: number, room: number) => (room > 0 ? between(0, (at - EDGE) / room, 1) : 0);
  return { side: 'float', x: share(x, film.w - bar.w - 2 * EDGE), y: share(y, film.h - bar.h - 2 * EDGE) };
}

/** In CSS, so a turned phone or a resized window needs no measuring. */
export function floatStyle(place: BarPlace): { left: string; top: string; translate: string } | undefined {
  if (place.side !== 'float') return undefined;
  const at = (share: number) => `calc(${EDGE}px + ${share} * (100% - ${2 * EDGE}px))`;
  return { left: at(place.x), top: at(place.y), translate: `${-100 * place.x}% ${-100 * place.y}%` };
}
