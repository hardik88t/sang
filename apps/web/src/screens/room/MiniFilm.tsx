import { t } from '@sang/words';
import { Maximize2, Pause, Play, X } from 'lucide-react';
import { type PointerEvent as Pointer, useState } from 'react';
import { flushSync } from 'react-dom';
import { IconButton } from '@/ui';
import { toggleLabel } from './words.ts';

export interface Corner {
  x: 'left' | 'right';
  y: 'top' | 'bottom';
}

/** What lies on the film while it is small. A tap goes back to the room; pulled away, it goes to the corner it was let go near. */
export function MiniFilm({
  name,
  playing,
  onToggle,
  onOpen,
  onLeave,
}: {
  /** The room's. null: watching alone. */
  name: string | null;
  playing: boolean | null;
  onToggle: () => void;
  onOpen: () => void;
  onLeave: () => void;
}) {
  const back = name === null ? t('Back to the film') : t('Back to {place}', { place: name });
  return (
    <div className="group absolute inset-0">
      <button
        type="button"
        aria-label={back}
        title={back}
        onClick={onOpen}
        className="absolute inset-0 grid place-items-center"
      >
        <Maximize2 size={24} aria-hidden className="words-on-film opacity-0 mouse:group-hover:opacity-100" />
      </button>
      <IconButton
        label={name === null ? t('Stop watching') : t('Leave {name}', { name })}
        icon={X}
        onClick={onLeave}
        look="film"
        className="absolute top-1 right-1"
      />
      {playing !== null && (
        <IconButton
          label={toggleLabel({ playing, alone: name === null })}
          icon={playing ? Pause : Play}
          onClick={onToggle}
          look="film"
          className="absolute bottom-1 left-1"
        />
      )}
    </div>
  );
}

/** Pulls the small film about. It moves by `translate` alone, and rests in one of the four corners. */
export function useCorner() {
  const [corner, setCorner] = useState<Corner>({ x: 'right', y: 'bottom' });
  const pull = (down: Pointer<HTMLElement>) => {
    if (down.button !== 0) return;
    const el = down.currentTarget;
    let pulled = false;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      const [dx, dy] = [e.clientX - down.clientX, e.clientY - down.clientY];
      pulled ||= Math.hypot(dx, dy) > 8;
      if (pulled) el.style.translate = `${dx}px ${dy}px`;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      stop.abort();
      if (!pulled) return;
      const was = el.getBoundingClientRect();
      el.style.translate = '';
      if (e.type === 'pointerup')
        flushSync(() =>
          setCorner({
            x: was.left + was.width / 2 < innerWidth / 2 ? 'left' : 'right',
            y: was.top + was.height / 2 < innerHeight / 2 ? 'top' : 'bottom',
          }),
        );
      const is = el.getBoundingClientRect();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        el.animate([{ translate: `${was.left - is.left}px ${was.top - is.top}px` }, { translate: '0 0' }], {
          duration: 240,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
      // The click that follows was the end of the pull, not a tap.
      const swallow = (click: Event) => click.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    };
    // On the window: a quick mouse is outside the film before the first move is told.
    const stop = new AbortController();
    window.addEventListener('pointermove', move, stop);
    window.addEventListener('pointerup', end, stop);
    window.addEventListener('pointercancel', end, stop);
  };
  return { corner, pull };
}
