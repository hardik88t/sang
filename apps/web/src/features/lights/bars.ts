/** Where the film's picture is in its box, in pixels. */
export interface Picture {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A blank bar beside the picture, and the side of it the picture is on. */
export interface Bar {
  fades: 'left' | 'right' | 'top' | 'bottom';
  size: number;
}

// Thinner than this and lighting it looks like a flaw in the picture.
const LEAST = 6;

/** The blank bars around the picture. None: it fills its box. */
export function barsAround(box: { w: number; h: number }, picture: Picture): Bar[] {
  if (!box.w || !box.h || !picture.w || !picture.h) return [];
  const all: Bar[] = [
    { fades: 'left', size: picture.x },
    { fades: 'right', size: box.w - picture.x - picture.w },
    { fades: 'top', size: picture.y },
    { fades: 'bottom', size: box.h - picture.y - picture.h },
  ];
  return all.filter((bar) => bar.size >= LEAST).map((bar) => ({ ...bar, size: Math.ceil(bar.size) }));
}
