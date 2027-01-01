import { biggest, type HowBig, heldSize } from '@sang/moments/web';
import { t } from '@sang/words';
import { type CSSProperties, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GROWS_FROM_MS, GROWS_MS, grown, growsIn } from './growing.ts';
import { useHoldSteps } from './useHoldSteps.ts';

/** It starts to grow, and is as big as it gets. */
const STEPS_MS = [GROWS_FROM_MS, GROWS_FROM_MS + GROWS_MS];
/** Held this long it counts as a big one, and as a huge one, for what sets off an effect and for pages from before it grew. */
const BIG = grown(400 - GROWS_FROM_MS);
const HUGE = grown(1_000 - GROWS_FROM_MS);

const filmHeight = () => document.querySelector('.sang-moments')?.clientHeight || innerHeight;

/** A reaction: a tap sends it. Held it grows over the finger, and let go it flies as big as it was. */
export function HoldEmoji({
  emoji,
  className,
  onSend,
  onCustomize,
}: {
  emoji: string;
  className: string;
  onSend: (emoji: string, big: HowBig) => void;
  onCustomize: () => void;
}) {
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const since = useRef(0);
  const press = useHoldSteps({
    steps: STEPS_MS,
    onStep: (step, el) => {
      // As big as it gets: felt, as it waits there.
      if (step === 2) return void navigator.vibrate?.(20);
      since.current = performance.now();
      const film = filmHeight();
      const most = biggest(film);
      const at = growsIn(el.getBoundingClientRect(), most, { width: innerWidth, height: innerHeight });
      setStyle({
        left: at.left,
        top: at.top,
        width: at.side,
        height: at.side,
        // Drawn at its biggest and made smaller, so it's sharp at any size and only the scale moves.
        fontSize: most,
        transformOrigin: `${at.from.x}px ${at.from.y}px`,
        animationDuration: `${GROWS_MS}ms`,
        ['--from' as string]: heldSize(0, film) / most,
      });
    },
    onEnd: () => setStyle(null),
    onHeld: (step) => {
      const held = step === 2 ? 1 : grown(performance.now() - since.current);
      onSend(emoji, { size: held >= HUGE ? 3 : held >= BIG ? 2 : 1, held });
    },
    onTap: () => onSend(emoji, { size: 1 }),
    onMenu: onCustomize,
  });
  return (
    <button
      type="button"
      className={className}
      title={t('Tap to react · Hold for a big one · Right-click to customize')}
      {...press}
    >
      {emoji}
      {style &&
        createPortal(
          <span className="sang-held-emoji" aria-hidden="true" style={style}>
            {emoji}
          </span>,
          document.fullscreenElement ?? document.body,
        )}
    </button>
  );
}
