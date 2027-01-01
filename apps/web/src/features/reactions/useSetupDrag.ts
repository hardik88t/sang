// Dragging an emoji to another place in the list, or onto the X at its end.
import { type PointerEvent as Pointer, type RefObject, useEffect, useRef, useState } from 'react';
import { type Cell, placeAt } from './arrange.ts';

const START_PX = 7; // before a press of a mouse becomes a drag
const HOLD_MS = 220; // and for how long a finger stays: until then it may be scrolling the page
const EDGE_PX = 56; // this near to the top or bottom of what scrolls, it scrolls
const STEP_PX = 7;

export interface SetupDrag {
  emoji: string;
  /** The place it would go. null: onto the X. */
  at: number | null;
  x: number;
  y: number;
  touch: boolean;
}

/** `list`: the box of the places, each with `data-place` as CSS `order`, and the X with `data-out`. */
export function useSetupDrag(list: RefObject<HTMLElement | null>, onDrop: (drag: SetupDrag) => void) {
  const [drag, setDrag] = useState<SetupDrag | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const stop = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const place = (x: number, y: number) => {
    const box = list.current;
    if (!box) return 0;
    const out = box.querySelector('[data-out]')?.getBoundingClientRect();
    if (out && x > out.left && x < out.right && y > out.top && y < out.bottom) return null;
    const cells = [...box.querySelectorAll<HTMLElement>('[data-place]')]
      .sort((a, b) => Number(a.style.order) - Number(b.style.order))
      .map((el): Cell => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
    const { left, top } = box.getBoundingClientRect();
    return placeAt(x - left, y - top, cells);
  };

  const press = (e: Pointer, emoji: string) => {
    dragged.current = false;
    if (stop.current || !e.isPrimary || e.button !== 0) return;
    const { pointerId } = e;
    const touch = e.pointerType !== 'mouse';
    const from = { x: e.clientX, y: e.clientY };
    const scroller = list.current?.closest('[data-sheet]') ?? document.scrollingElement;
    let last = from;
    let now: SetupDrag | null = null;
    const follow = () => {
      now = { emoji, at: place(last.x, last.y), ...last, touch };
      setDrag(now);
    };
    const begin = () => {
      dragged.current = true;
      navigator.vibrate?.(10);
      follow();
    };
    const held = touch ? setTimeout(begin, HOLD_MS) : undefined;
    const near = setInterval(() => {
      if (!now || !scroller) return;
      const box = scroller === document.scrollingElement ? null : scroller.getBoundingClientRect();
      const [top, bottom] = box ? [box.top, box.bottom] : [0, innerHeight];
      const by = last.y > bottom - EDGE_PX ? STEP_PX : last.y < top + EDGE_PX ? -STEP_PX : 0;
      if (!by) return;
      scroller.scrollBy(0, by);
      follow();
    }, 16);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      last = { x: ev.clientX, y: ev.clientY };
      if (now) return follow();
      if (Math.hypot(last.x - from.x, last.y - from.y) < START_PX) return;
      if (touch) stop.current?.();
      else begin();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const was = now;
      stop.current?.();
      if (was && ev.type === 'pointerup') drop.current(was);
    };
    // Once it drags, the finger doesn't scroll. Only this can still say so after the touch began.
    const still = (ev: TouchEvent) => now && ev.cancelable && ev.preventDefault();
    stop.current = () => {
      stop.current = null;
      clearTimeout(held);
      clearInterval(near);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('touchmove', still);
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('touchmove', still, { passive: false });
  };

  /** A drag can end in a click too, which isn't a tap. One made by a key has no `detail`, and always counts. */
  const tap = (fn: () => void) => (e: { detail: number }) => {
    if (!dragged.current || e.detail === 0) fn();
    dragged.current = false;
  };
  return { drag, press, tap };
}
