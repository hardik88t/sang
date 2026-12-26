import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Hold a reaction this long for a big one, then a huge one.
const STEPS_MS = [400, 1000] as const;
const SCALE = [1, 1.7, 2.6] as const;
const SLOP_PX = 12;

/** A reaction button: a tap sends it, holding it sends a bigger one. */
export function HoldEmoji({ emoji, className, onSend, onCustomize, ...rest }: {
  emoji: string;
  className: string;
  onSend: (emoji: string, size: 1 | 2 | 3) => void;
  onCustomize: () => void;
  'data-emoji-item'?: boolean;
}) {
  const [held, setHeld] = useState<{ size: 1 | 2 | 3; x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; size: 1 | 2 | 3; timers: number[]; mouse: boolean } | null>(null);
  const swallow = useRef(false);      // the click that ends a hold

  const end = () => {
    press.current?.timers.forEach((t) => window.clearTimeout(t));
    press.current = null;
    setHeld(null);
  };
  useEffect(() => end, []);

  return (
    <button
      type="button"
      {...rest}
      className={className}
      title="Tap to react · Hold for a big one · Right-click to customize"
      onPointerDown={(e) => {
        swallow.current = false;
        if (e.button !== 0) return;
        end();
        const box = e.currentTarget.getBoundingClientRect();
        const at = { x: box.x + box.width / 2, y: box.y };
        const grow = (size: 2 | 3) => () => {
          if (!press.current) return;
          press.current.size = size;
          setHeld({ size, ...at });
          navigator.vibrate?.(size === 3 ? 25 : 12);
        };
        press.current = { x: e.clientX, y: e.clientY, size: 1, mouse: e.pointerType === 'mouse', timers: [window.setTimeout(grow(2), STEPS_MS[0]), window.setTimeout(grow(3), STEPS_MS[1])] };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX) { swallow.current = p.size > 1; end(); }
      }}
      onPointerUp={() => {
        const size = press.current?.size ?? 1;
        end();
        if (size > 1) { swallow.current = true; onSend(emoji, size); }
      }}
      onPointerCancel={end}
      onPointerLeave={end}
      onClick={() => {
        if (swallow.current) { swallow.current = false; return; }
        onSend(emoji, 1);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (press.current && !press.current.mouse) return;   // a finger holding it, not a right-click
        end();
        onCustomize();
      }}
    >
      {emoji}
      {held && createPortal(
        <span className="sang-held-emoji" aria-hidden="true" style={{ left: Math.min(window.innerWidth - 50, Math.max(50, held.x)), top: held.y, scale: SCALE[held.size - 1] }}>{emoji}</span>,
        document.fullscreenElement ?? document.body,
      )}
    </button>
  );
}
