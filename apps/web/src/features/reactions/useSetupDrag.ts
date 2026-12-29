// Dragging an emoji along the bar, off it, or onto it from the ones below.
import { type PointerEvent as Pointer, type RefObject, useEffect, useRef, useState } from 'react';
import { type Cell, placeAt } from './arrange.ts';

const START = 7; // px before a press becomes a drag

export interface SetupDrag {
  emoji: string;
  /** Picked up from the bar, not from below. */
  onBar: boolean;
  /** The place it would go, or -1 off the bar. */
  at: number;
  x: number;
  y: number;
  touch: boolean;
}

/** `bar`: the box of the places, each with `data-on-bar` and its place as CSS `order`. */
export function useSetupDrag(bar: RefObject<HTMLElement | null>, onDrop: (drag: SetupDrag) => void) {
  const [drag, setDrag] = useState<SetupDrag | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const stop = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const place = (x: number, y: number, counted: boolean) => {
    const box = bar.current;
    if (!box) return -1;
    const cells = [...box.querySelectorAll<HTMLElement>('[data-on-bar]')]
      .filter((el) => el.offsetWidth)
      .sort((a, b) => Number(a.style.order) - Number(b.style.order))
      .map((el): Cell => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
    return placeAt(x, y, box.getBoundingClientRect(), cells, counted);
  };

  const press = (e: Pointer, emoji: string, from: number) => {
    dragged.current = false;
    if (stop.current || !e.isPrimary || e.button !== 0) return;
    const { pointerId, clientX, clientY } = e;
    const touch = e.pointerType !== 'mouse';
    let now: SetupDrag | null = null;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!now) {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < START) return;
        dragged.current = true;
        navigator.vibrate?.(10);
      }
      const counted = now ? now.at >= 0 : from >= 0;
      now = {
        emoji,
        onBar: from >= 0,
        at: place(ev.clientX, ev.clientY, counted),
        x: ev.clientX,
        y: ev.clientY,
        touch,
      };
      setDrag(now);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop.current?.();
      if (now && ev.type === 'pointerup') drop.current(now);
    };
    stop.current = () => {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  /** A drag ends in a click too, which isn't a tap. */
  const tap = (fn: () => void) => () => {
    if (dragged.current) dragged.current = false;
    else fn();
  };
  return { drag, press, tap };
}
