import { useEffect, useState, type RefObject } from 'react';

/** The blank bars beside a fitted video: `side` px left and right, or `top` px above and below. */
export interface Bars { side: number; top: number }

// Thinner than this and lighting it looks like a flaw in the picture.
const LEAST = 6;

export function barsAround(box: { w: number; h: number }, video: { w: number; h: number }): Bars {
  if (!box.w || !box.h || !video.w || !video.h) return { side: 0, top: 0 };
  const scale = Math.min(box.w / video.w, box.h / video.h);
  const side = (box.w - video.w * scale) / 2;
  const top = (box.h - video.h * scale) / 2;
  return { side: side < LEAST ? 0 : side, top: top < LEAST ? 0 : top };
}

/** Follows the video as its box or its picture changes size. */
export function useBars(ref: RefObject<HTMLVideoElement | null>): Bars {
  const [bars, setBars] = useState<Bars>({ side: 0, top: 0 });
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const measure = () => {
      const next = barsAround({ w: v.clientWidth, h: v.clientHeight }, { w: v.videoWidth, h: v.videoHeight });
      setBars((was) => (was.side === next.side && was.top === next.top ? was : next));
    };
    measure();
    const box = new ResizeObserver(measure);
    box.observe(v);
    const events = ['loadedmetadata', 'resize', 'emptied'];
    for (const e of events) v.addEventListener(e, measure);
    return () => {
      box.disconnect();
      for (const e of events) v.removeEventListener(e, measure);
    };
  }, [ref]);
  return bars;
}
