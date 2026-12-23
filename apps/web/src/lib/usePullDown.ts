// Pull a panel down to close it: from its top, or from a list inside it that is
// scrolled to its top. Anywhere else in the list, the finger scrolls. Text
// boxes, sliders and anything marked data-no-pull keep their own touch.
import { useEffect, useRef, type RefObject } from 'react';

const OWN_TOUCH = '[data-no-pull], input, textarea, select';

/** `slide`: the panel has no way out of its own, so it slides the rest of the way before it closes, or back up. */
export function usePullDown(box: RefObject<HTMLElement | null>, onClose: () => void, on = true, slide = false) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = box.current;
    if (!el || !on) return;
    let from: { x: number; y: number; t: number; on: boolean } | null = null;
    let timer = 0;
    // Only a panel being pulled is moved: a moved one would hold any window drawn inside it.
    const put = (px: number | null, ease = false) => {
      if (!slide) {
        if (px === null) el.style.removeProperty('--drag');
        else el.style.setProperty('--drag', `${px}px`);
        return;
      }
      el.style.transition = ease ? 'transform 180ms ease-out' : 'none';
      el.style.transform = px === null ? '' : `translateY(${px}px)`;
    };
    const start = (e: TouchEvent) => {
      from = null;
      const t = e.touches[0];
      const target = e.target as HTMLElement;
      if (!t || e.touches.length > 1 || target.closest(OWN_TOUCH)) return;
      for (let n: HTMLElement | null = target; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return;
      window.clearTimeout(timer);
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
      put(Math.max(0, dy));
    };
    const end = (e: TouchEvent) => {
      const f = from;
      from = null;
      if (!f?.on) return;
      const dy = (e.changedTouches[0]?.clientY ?? f.y) - f.y;
      const quick = dy > 24 && dy / Math.max(1, e.timeStamp - f.t) > 0.5;
      const away = e.type === 'touchend' && (dy > 60 || quick);
      if (!slide) {
        if (away) close.current();
        else put(null);
        return;
      }
      put(away ? el.offsetHeight + 40 : 0, true);
      timer = window.setTimeout(() => {
        if (away) close.current();
        put(null);
      }, 180);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [box, on, slide]);
}
