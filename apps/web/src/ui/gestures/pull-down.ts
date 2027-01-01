// Under the film a window closes with a pull down: it follows the finger. From its head anywhere, from its list only
// while that is at its top, so a list still scrolls. Touch events and not pointer ones: only they can keep the browser
// from taking the finger for a scroll.
import { type RefObject, useEffect, useRef } from 'react';

const START_PX = 10;

/** `box`: what moves. Nothing in it that a finger drags itself (`data-row-handle`) or writes in starts a pull. */
export function usePullDown(box: RefObject<HTMLElement | null>, on: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    let from: { x: number; y: number; at: number; pulls: boolean } | null = null;
    let by = 0;
    const atTop = (target: EventTarget | null) => {
      for (let it = target as Element | null; it && it !== el.parentElement; it = it.parentElement)
        if (it.scrollTop > 0) return false;
      return true;
    };
    const start = (e: TouchEvent) => {
      const [finger] = e.touches;
      const isFree = !(e.target as Element).closest('textarea, input, [data-row-handle]') && atTop(e.target);
      from =
        finger && e.touches.length === 1 && isFree
          ? { x: finger.clientX, y: finger.clientY, at: e.timeStamp, pulls: false }
          : null;
      by = 0;
    };
    const move = (e: TouchEvent) => {
      const [finger] = e.touches;
      if (!from || !finger) return;
      const dx = Math.abs(finger.clientX - from.x);
      const dy = finger.clientY - from.y;
      if (!from.pulls) {
        if (dy < 0 || dx > dy) {
          if (Math.max(dx, -dy) > START_PX) from = null;
          return;
        }
        from.pulls = dy > START_PX;
      }
      // Also before it's sure: the browser decides by the first few pixels.
      if (e.cancelable) e.preventDefault();
      if (!from.pulls) return;
      by = Math.max(0, dy);
      el.style.transition = 'none';
      el.style.transform = `translateY(${by}px)`;
    };
    const end = (e: TouchEvent) => {
      const was = from;
      from = null;
      if (!was?.pulls) return;
      const goes = e.type === 'touchend' && (by > 80 || (by > 30 && by / Math.max(1, e.timeStamp - was.at) > 0.5));
      el.style.transition = 'transform 160ms ease-out';
      el.style.transform = goes ? 'translateY(100%)' : '';
      setTimeout(() => {
        if (goes) close.current();
        el.style.transition = '';
        el.style.transform = '';
      }, 170);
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
  }, [box, on]);
}
