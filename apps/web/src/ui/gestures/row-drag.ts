// Moving a row of a list by its handle, with a finger, a mouse or the arrow
// keys: the row follows the finger, the others make room, and a list longer
// than the screen scrolls while the row is held near its top or bottom.
// The rows are all the same height.
import { type KeyboardEvent, type PointerEvent as Pointer, useEffect, useMemo, useRef, useState } from 'react';
import { useSteady } from '../steady.ts';

export interface RowHandle {
  down: (e: Pointer, i: number) => void;
  move: (e: Pointer) => void;
  up: (e: Pointer) => void;
  cancel: (e: Pointer) => void;
  key: (e: KeyboardEvent, i: number) => void;
}

export function useRowDrag({
  count,
  row,
  scroller,
  edge = [44, 44],
  onMove,
}: {
  count: number;
  /** A row's height now. */
  row: () => number;
  /** What scrolls the list. */
  scroller: () => HTMLElement | null;
  /** How near its top and bottom a held row makes it scroll. */
  edge?: [number, number];
  onMove: (from: number, to: number) => void;
}) {
  const drag = useRef<{
    id: number;
    from: number;
    y0: number;
    y: number;
    s0: number;
    h: number;
    box: HTMLElement | null;
    frame: number;
  } | null>(null);
  const [at, setAt] = useState<{ from: number; dy: number; h: number } | null>(null);
  useEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame);
    },
    [],
  );

  const landing = (from: number, dy: number, h: number) => Math.max(0, Math.min(count - 1, from + Math.round(dy / h)));
  const dyOf = (d: NonNullable<typeof drag.current>) => d.y - d.y0 + (d.box?.scrollTop ?? 0) - d.s0;
  const follow = () => {
    const d = drag.current;
    if (d) setAt({ from: d.from, dy: dyOf(d), h: d.h });
  };
  const roll = () => {
    const d = drag.current;
    if (!d?.box) return;
    const whole = d.box === document.scrollingElement;
    const r = whole ? { top: 0, bottom: window.innerHeight } : d.box.getBoundingClientRect();
    const by = d.y < r.top + edge[0] ? -8 : d.y > r.bottom - edge[1] ? 8 : 0;
    if (by) {
      const was = d.box.scrollTop;
      d.box.scrollTop += by;
      if (d.box.scrollTop !== was) follow();
    }
    d.frame = requestAnimationFrame(roll);
  };
  const end = (e: Pointer) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return null;
    cancelAnimationFrame(d.frame);
    drag.current = null;
    setAt(null);
    return d;
  };
  const now: RowHandle = {
    down: (e, i) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const box = scroller();
      drag.current = {
        id: e.pointerId,
        from: i,
        y0: e.clientY,
        y: e.clientY,
        s0: box?.scrollTop ?? 0,
        h: row(),
        box,
        frame: 0,
      };
      drag.current.frame = requestAnimationFrame(roll);
      follow();
      navigator.vibrate?.(10);
    },
    move: (e) => {
      if (drag.current?.id !== e.pointerId) return;
      drag.current.y = e.clientY;
      follow();
    },
    up: (e) => {
      const d = end(e);
      if (!d) return;
      d.y = e.clientY;
      const to = landing(d.from, dyOf(d), d.h);
      if (to !== d.from) onMove(d.from, to);
    },
    cancel: (e) => {
      end(e);
    },
    key: (e, i) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      e.stopPropagation();
      const to = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (to >= 0 && to < count) onMove(i, to);
    },
  };
  const down = useSteady(now.down);
  const move = useSteady(now.move);
  const up = useSteady(now.up);
  const cancel = useSteady(now.cancel);
  const key = useSteady(now.key);
  const handle = useMemo<RowHandle>(() => ({ down, move, up, cancel, key }), [down, move, up, cancel, key]);
  const over = at ? landing(at.from, at.dy, at.h) : -1;
  return {
    /** The same one at every drawing. */
    handle,
    /** The row being moved, or -1. */
    dragging: at ? at.from : -1,
    /** How far row i is from its own place while one is moved. */
    shift: (i: number) =>
      !at ? 0 : at.from === i ? at.dy : i > at.from && i <= over ? -at.h : i < at.from && i >= over ? at.h : 0,
  };
}
