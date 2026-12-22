// Pull a panel down to close it: from its top, or from a list inside it that is
// scrolled to its top. Anywhere else in the list, the finger scrolls. Anything
// marked data-no-pull keeps its own drag.
import { useEffect, useRef, type RefObject } from 'react';

export function usePullDown(box: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let from: { x: number; y: number; t: number; on: boolean } | null = null;
    const start = (e: TouchEvent) => {
      from = null;
      const t = e.touches[0];
      const target = e.target as HTMLElement;
      if (!t || e.touches.length > 1 || target.closest('[data-no-pull]')) return;
      const list = target.closest<HTMLElement>('[data-pull-list]');
      if (list && list.scrollTop > 0) return;
      from = { x: t.clientX, y: t.clientY, t: e.timeStamp, on: false };
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!from || !t) return;
      const dy = t.clientY - from.y;
      if (!from.on) {
        const dx = Math.abs(t.clientX - from.x);
        if (dy < 0 || dx > Math.abs(dy)) { from = null; return; }
        if (dy < 4) return;
        from.on = true;
      }
      if (e.cancelable) e.preventDefault();
      el.style.setProperty('--drag', `${Math.max(0, dy)}px`);
    };
    const end = (e: TouchEvent) => {
      const f = from;
      from = null;
      if (!f?.on) return;
      const dy = (e.changedTouches[0]?.clientY ?? f.y) - f.y;
      const quick = dy > 24 && dy / Math.max(1, e.timeStamp - f.t) > 0.5;
      if (e.type === 'touchend' && (dy > 60 || quick)) close.current();
      else el.style.removeProperty('--drag');
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [box]);
}
