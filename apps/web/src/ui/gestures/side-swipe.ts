// Beside the video, a side window closes with a swipe to the right: it follows
// the finger. The chat's has to start at its left edge. Never while typing, from
// a row of reactions or a queue row's handle, and up or down still scrolls.
import { type PointerEvent as Pointer, useRef } from 'react';

export const EDGE = 56;

export function useSideSwipe(on: () => boolean, onClose: () => void, within = Infinity) {
  const from = useRef<{ id: number; x0: number; y0: number; t0: number; on: boolean } | null>(null);
  const down = (e: Pointer<HTMLElement>) => {
    from.current = null;
    if (e.pointerType === 'mouse' || !on()) return;
    if ((e.target as HTMLElement).closest('textarea, input, [data-emoji-row], [data-row-handle]')) return;
    if (e.clientX - e.currentTarget.getBoundingClientRect().left > within) return;
    from.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, on: false };
  };
  const move = (e: Pointer<HTMLElement>) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    const dx = e.clientX - f.x0;
    const dy = Math.abs(e.clientY - f.y0);
    if (!f.on) {
      if ((dy > 10 && dy > dx) || dx < -10) {
        from.current = null;
        return;
      }
      if (dx < 10) return;
      f.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.style.transition = 'none';
    }
    e.stopPropagation(); // the row under the finger stays put
    e.currentTarget.style.transform = `translateX(${Math.max(0, dx)}px)`;
  };
  const up = (e: Pointer<HTMLElement>) => {
    const f = from.current;
    from.current = null;
    if (!f?.on || f.id !== e.pointerId) return;
    const el = e.currentTarget;
    const dx = e.clientX - f.x0;
    const close = e.type === 'pointerup' && (dx > 80 || (dx > 30 && dx / Math.max(1, e.timeStamp - f.t0) > 0.5));
    el.style.transition = 'transform 160ms ease-out';
    el.style.transform = close ? 'translateX(100%)' : '';
    window.setTimeout(() => {
      if (close) onClose();
      el.style.transition = '';
      el.style.transform = '';
    }, 170);
  };
  return { onPointerDownCapture: down, onPointerMoveCapture: move, onPointerUpCapture: up, onPointerCancelCapture: up };
}
export type SideSwipe = ReturnType<typeof useSideSwipe>;
