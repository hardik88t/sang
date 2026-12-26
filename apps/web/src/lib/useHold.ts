// Holding a finger (or the mouse) on something: `onHold` after half a second.
// The click that ends the hold does nothing; moving away, or scrolling, calls it off.
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 450;
const SLOP_PX = 10;

export function useHold(onHold: (() => void) | undefined, onClick: ((e: MouseEvent) => void) | undefined) {
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const swallow = useRef(false);
  const latest = useRef(onHold);
  latest.current = onHold;
  const end = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => end, []);
  return {
    onPointerDown: (e: PointerEvent) => {
      end();
      swallow.current = false;
      if (e.button !== 0 || !latest.current) return;
      const timer = window.setTimeout(() => {
        press.current = null;
        swallow.current = true;
        navigator.vibrate?.(15);
        latest.current?.();
      }, HOLD_MS);
      press.current = { x: e.clientX, y: e.clientY, timer };
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX) end();
    },
    onPointerUp: end,
    onPointerCancel: end,
    onPointerLeave: end,
    onClick: (e: MouseEvent) => {
      if (swallow.current) { swallow.current = false; return; }
      onClick?.(e);
    },
  };
}
