import type { ChatReact } from '@sang/protocol/room';
import { SmilePlus } from 'lucide-react';
import { useState } from 'react';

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
  const pick = (emoji: string) => {
    setOpen(false);
    onReact(emoji);
  };
  return (
    <>
      <button
        type="button"
        className="sang-chat-smiley"
        aria-label="React to this message"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <SmilePlus />
      </button>
      {open && (
        <fieldset className="sang-chat-choices" aria-label="Pick a reaction">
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
                aria-label={`${emoji} from ${names}`}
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
