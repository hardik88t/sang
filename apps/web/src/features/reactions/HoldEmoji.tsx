import type { ReactionSize } from '@sang/protocol/room';
import { t } from '@sang/words';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useHoldSteps } from './useHoldSteps.ts';

const STEPS_MS = [400, 1_000];
const SCALES = [1, 1.7, 2.6];

/** A reaction: a tap sends it, held it grows under the finger and goes as a big one, then a huge one. */
export function HoldEmoji({
  emoji,
  className,
  onSend,
  onCustomize,
}: {
  emoji: string;
  className: string;
  onSend: (emoji: string, size: ReactionSize) => void;
  onCustomize: () => void;
}) {
  const [held, setHeld] = useState<{ step: number; x: number; y: number } | null>(null);
  const press = useHoldSteps({
    steps: STEPS_MS,
    onStep: (step, el) => {
      const box = el.getBoundingClientRect();
      setHeld({ step, x: Math.min(innerWidth - 50, Math.max(50, box.x + box.width / 2)), y: box.y });
      navigator.vibrate?.(step === 2 ? 25 : 12);
    },
    onEnd: () => setHeld(null),
    onHeld: (step) => onSend(emoji, step === 2 ? 3 : 2),
    onTap: () => onSend(emoji, 1),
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
      {held &&
        createPortal(
          <span
            className="sang-held-emoji"
            aria-hidden="true"
            style={{ left: held.x, top: held.y, scale: SCALES[held.step] }}
          >
            {emoji}
          </span>,
          document.fullscreenElement ?? document.body,
        )}
    </button>
  );
}
