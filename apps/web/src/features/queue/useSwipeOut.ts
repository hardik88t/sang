import { type PointerEvent as Pointer, useRef } from 'react';
import { goesOut } from './order.ts';

const START_PX = 10;

/** A row pulled aside with a finger leaves the list. `leftOnly`: pulling right already closes the window it's in. */
export function useSwipeOut(leftOnly: boolean, onOut: () => void) {
  const from = useRef<{ id: number; x: number; y: number; at: number; on: boolean } | null>(null);
  const back = (el: HTMLElement) => {
    el.style.transition = 'translate 160ms ease-out, opacity 160ms ease-out';
    el.style.translate = '';
    el.style.opacity = '';
  };
  return {
    onPointerDown(e: Pointer<HTMLElement>) {
      if (e.pointerType === 'mouse' || (e.target as Element).closest('[data-row-handle]')) return;
      from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, on: false };
    },
    onPointerMove(e: Pointer<HTMLElement>) {
      const f = from.current;
      if (f?.id !== e.pointerId) return;
      const dx = e.clientX - f.x;
      if (!f.on) {
        if (Math.abs(e.clientY - f.y) > START_PX || (leftOnly && dx > START_PX)) from.current = null;
        else if (Math.abs(dx) > START_PX) {
          f.on = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }
      const el = e.currentTarget;
      const by = leftOnly ? Math.min(0, dx) : dx;
      el.style.transition = 'none';
      el.style.translate = `${by}px 0`;
      el.style.opacity = String(Math.max(0.3, 1 - Math.abs(by) / el.clientWidth));
    },
    onPointerUp(e: Pointer<HTMLElement>) {
      const f = from.current;
      from.current = null;
      if (f?.id !== e.pointerId || !f.on) return;
      const el = e.currentTarget;
      const dx = leftOnly ? Math.min(0, e.clientX - f.x) : e.clientX - f.x;
      if (!goesOut(dx, e.timeStamp - f.at, el.clientWidth)) return back(el);
      el.style.transition = 'translate 140ms ease-in, opacity 140ms ease-in';
      el.style.translate = `${Math.sign(dx) * 100}% 0`;
      el.style.opacity = '0';
      setTimeout(onOut, 140);
      // The room may say no: then it's still here, and has to be seen.
      setTimeout(() => el.isConnected && back(el), 2_500);
    },
    onPointerCancel(e: Pointer<HTMLElement>) {
      if (from.current?.on) back(e.currentTarget);
      from.current = null;
    },
  };
}
