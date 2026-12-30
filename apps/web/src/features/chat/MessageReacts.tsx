import type { ChatReact } from '@sang/protocol/room';
import { t } from '@sang/words';
import { SmilePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Under a message: who reacted with what, and a smiley to add yours. */
export function MessageReacts({
  reacts = [],
  me,
  choices,
  onReact,
}: {
  reacts?: readonly ChatReact[];
  /** Your account. */
  me: string;
  choices: readonly string[];
  onReact: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const smiley = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLFieldSetElement>(null);
  // A press anywhere else closes them, and so does Escape.
  useEffect(() => {
    if (!open) return;
    const down = ({ target }: Event) => {
      if (!box.current?.contains(target as Node) && !smiley.current?.contains(target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // This press was for them, not for what is under them.
      e.stopPropagation();
      setOpen(false);
      smiley.current?.focus();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const pick = (emoji: string) => {
    setOpen(false);
    onReact(emoji);
  };
  return (
    <>
      <button
        ref={smiley}
        type="button"
        className="sang-chat-smiley"
        aria-label={t('React to this message')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <SmilePlus />
      </button>
      {open && (
        <fieldset ref={box} className="sang-chat-choices" aria-label={t('Pick a reaction')}>
          {choices.map((emoji) => (
            <button key={emoji} type="button" onClick={() => pick(emoji)}>
              {emoji}
            </button>
          ))}
        </fieldset>
      )}
      {reacts.length > 0 && (
        <div className="sang-chat-reacts">
          {reacts.map(({ emoji, who }) => {
            const names = who.map((w) => w.name).join(', ');
            return (
              <button
                key={emoji}
                type="button"
                title={names}
                aria-label={t('{emoji} from {names}', { emoji, names })}
                aria-pressed={who.some((w) => w.account === me)}
                onClick={() => pick(emoji)}
              >
                <span>{emoji}</span>
                {who.length > 1 && who.length}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
