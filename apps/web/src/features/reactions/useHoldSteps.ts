// Pressing something and holding it. Each step comes after its time; letting go says how
// far it got, and moving away, scrolling or losing the pointer calls it off. The click
// that ends a hold does nothing.
import { type MouseEvent, type PointerEvent, useEffect, useEffectEvent, useRef } from 'react';

export interface Hold {
  /** After this many ms, each a step further. */
  steps: readonly number[];
  /** Moving further than this is not a hold. */
  slop?: number;
  /** A step was reached, 1 for the first, with the finger still down. */
  onStep?: (step: number, el: HTMLElement) => void;
  /** Let go after this many steps, 1 or more. */
  onHeld?: (step: number) => void;
  /** Let go or called off, after any press. */
  onEnd?: () => void;
  /** A plain tap, click, Enter or Space. */
  onTap: () => void;
  /** A right-click with a mouse. */
  onMenu?: () => void;
}

export function useHoldSteps(hold: Hold) {
  const latest = useRef(hold);
  latest.current = hold;
  const press = useRef<{
    x: number;
    y: number;
    step: number;
    mouse: boolean;
    timers: ReturnType<typeof setTimeout>[];
  } | null>(null);
  const swallow = useRef(false);

  const end = () => {
    const was = press.current;
    if (!was) return 0;
    press.current = null;
    was.timers.forEach(clearTimeout);
    latest.current.onEnd?.();
    return was.step;
  };
  const gone = useEffectEvent(() => void end());
  useEffect(() => () => gone(), []);

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      swallow.current = false;
      if (e.button !== 0) return;
      end();
      const el = e.currentTarget;
      const timers = latest.current.steps.map((ms, i) =>
        setTimeout(() => {
          if (!press.current) return;
          press.current.step = i + 1;
          latest.current.onStep?.(i + 1, el);
        }, ms),
      );
      press.current = { x: e.clientX, y: e.clientY, step: 0, mouse: e.pointerType === 'mouse', timers };
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > (latest.current.slop ?? 12)) swallow.current = end() > 0;
    },
    onPointerUp: () => {
      const step = end();
      if (!step) return;
      swallow.current = true;
      latest.current.onHeld?.(step);
    },
    onPointerCancel: end,
    onPointerLeave: end,
    onClick: (e: MouseEvent) => {
      // A click from the keyboard is never the end of a hold.
      if (swallow.current && e.detail !== 0) {
        swallow.current = false;
        return;
      }
      latest.current.onTap();
    },
    onContextMenu: (e: MouseEvent) => {
      if (!latest.current.onMenu) return;
      e.preventDefault();
      if (press.current && !press.current.mouse) return; // a finger holding it, not a right-click
      end();
      latest.current.onMenu();
    },
  };
}
