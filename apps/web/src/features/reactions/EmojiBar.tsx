import type { HowBig } from '@sang/moments/web';
import { type Phrase, t } from '@sang/words';
import { GripHorizontal, GripVertical } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { type BarEdge, edgeAt, floatStyle, inside, type Size, shareOf } from './barPlace.ts';
import { HoldEmoji } from './HoldEmoji.tsx';
import { Leaving } from './Leaving.tsx';
import { reactionSettings } from './settings.ts';
import { worksHere } from './special.ts';
import './bar.css';

/** A finger must rest on the handle this long before it drags; a mouse drags at once. */
const TOUCH_HOLD_MS = 280;
const SLOP = 6;
const ATTACH: Record<BarEdge, Phrase> = { left: 'Attach left', right: 'Attach right', bottom: 'Attach bottom' };
const EDGES: { [key: string]: BarEdge } = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'bottom' };

export interface EmojiBarProps {
  /** Not on an upright phone. */
  show: boolean;
  onSend: (emoji: string, big: HowBig) => void;
  onCustomize: () => void;
}

interface Drag {
  id: number;
  /** Where it was pressed, and the bar's corner then, in the film. */
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  film: Size;
  /** Rested long enough to drag. */
  armed: boolean;
  moved: boolean;
  /** Its corner under the finger, before it's kept in the picture. */
  x: number;
  y: number;
  timer?: ReturnType<typeof setTimeout>;
}

/** Your reactions over the film. Inside the film's box, which must be positioned. */
export function EmojiBar({ show, onSend, onCustomize }: EmojiBarProps) {
  const { emojis: all, size, opacity, place } = useStore(reactionSettings);
  const emojis = all.filter(worksHere);
  const bar = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);
  const [lifted, setLifted] = useState(false);
  const [floating, setFloating] = useState(false); // under the finger, off its edge
  const [edge, setEdge] = useState<BarEdge | null>(null); // where it would attach
  const side = floating ? 'float' : place.side;

  // Where it's drawn while it moves: the page is only drawn when it comes near an edge.
  const follow = () => {
    const d = drag.current;
    const el = bar.current;
    if (!d?.moved || !el) return;
    const at = inside(d.x, d.y, { w: el.offsetWidth, h: el.offsetHeight }, d.film);
    el.style.left = `${at.x}px`;
    el.style.top = `${at.y}px`;
    el.style.translate = 'none';
  };
  useEffect(follow); // it lies down when it comes off an edge
  useEffect(() => () => clearTimeout(drag.current?.timer), []);

  const down = (e: PointerEvent<HTMLElement>) => {
    const el = bar.current;
    const film = el?.offsetParent?.getBoundingClientRect();
    if (e.button !== 0 || drag.current || !el || !film) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = el.getBoundingClientRect();
    const mouse = e.pointerType === 'mouse';
    const d: Drag = {
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      ox: box.left - film.left,
      oy: box.top - film.top,
      film: { w: film.width, h: film.height },
      armed: mouse,
      moved: false,
      x: 0,
      y: 0,
    };
    drag.current = d;
    if (!mouse)
      d.timer = setTimeout(() => {
        d.armed = true;
        setLifted(true);
        navigator.vibrate?.(8);
      }, TOUCH_HOLD_MS);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= SLOP) return;
      if (!d.armed) return end(e); // moved on before it rested: not a drag
      d.moved = true;
      setLifted(true);
      setFloating(true);
    }
    d.x = d.ox + dx;
    d.y = d.oy + dy;
    follow();
    setEdge(edgeAt(d.x, d.y, d.film));
  };
  const end = (e: PointerEvent) => {
    const d = drag.current;
    const el = bar.current;
    if (d?.id !== e.pointerId) return;
    drag.current = null;
    clearTimeout(d.timer);
    setLifted(false);
    setFloating(false);
    setEdge(null);
    if (!el || !d.moved) return;
    el.style.removeProperty('left');
    el.style.removeProperty('top');
    el.style.removeProperty('translate');
    const near = edgeAt(d.x, d.y, d.film);
    const own = { w: el.offsetWidth, h: el.offsetHeight };
    const at = inside(d.x, d.y, own, d.film);
    const next = near ? { side: near } : shareOf(at.x, at.y, own, d.film);
    Object.assign(el.style, floatStyle(next)); // React thinks these are still the old ones
    reactionSettings.set({ place: next });
  };
  const key = (e: KeyboardEvent) => {
    const to = EDGES[e.key];
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    reactionSettings.set({ place: { side: to } });
  };

  const upright = side === 'left' || side === 'right';
  return (
    <>
      {edge && (
        <div className="sang-bar-zone" data-edge={edge}>
          {t(ATTACH[edge])}
        </div>
      )}
      <Leaving show={show}>
        {(leaving) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: only keeps a tap between two emojis from reaching the film
          <section
            ref={bar}
            aria-label={t('Reactions')}
            className="sang-bar"
            data-own-touch
            data-side={side}
            data-size={size}
            data-opacity={opacity}
            data-lifted={lifted || undefined}
            data-leaving={leaving || undefined}
            style={floating ? undefined : floatStyle(place)}
            onClick={(e) => e.stopPropagation()}
            // Nor does it bring the film's title and controls: a reaction leaves the picture as it is.
            onFocus={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="sang-bar-cell sang-bar-handle"
              aria-label={t('Move the reactions bar: left, right or down arrow')}
              title={t('Hold and drag to move · Drop near an edge to attach')}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onLostPointerCapture={end}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={key}
            >
              {upright ? <GripHorizontal /> : <GripVertical />}
            </button>
            <div className="sang-bar-list">
              {emojis.map((emoji) => (
                <HoldEmoji
                  key={emoji}
                  emoji={emoji}
                  className="sang-bar-cell"
                  onSend={onSend}
                  onCustomize={onCustomize}
                />
              ))}
            </div>
          </section>
        )}
      </Leaving>
    </>
  );
}
