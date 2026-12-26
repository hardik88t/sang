import { useState } from 'react';
import { SmilePlus } from 'lucide-react';
import type { ChatReact } from '@sang/core';

/** Under a chat message: who reacted with what, and a smiley to add yours. */
export function ChatReacts({ reacts, mine, choices, onReact }: { reacts?: ChatReact[]; mine: string; choices: string[]; onReact: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const pick = (emoji: string) => { setOpen(false); onReact(emoji); };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="React to this message"
        aria-expanded={open}
        className={`absolute right-1 top-0 grid h-7 w-9 place-items-center text-muted-foreground cursor-pointer hover:text-foreground ${open ? '' : 'opacity-50 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/msg:opacity-100 focus-visible:!opacity-100'}`}
      >
        <SmilePlus className="h-4 w-4" />
      </button>
      {open && (
        <div role="group" aria-label="Pick a reaction" className="flex w-fit max-w-full gap-0.5 overflow-x-auto no-scrollbar rounded-full bg-[var(--chip)] px-1">
          {choices.map((emoji) => (
            <button key={emoji} type="button" onClick={() => pick(emoji)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg hover:bg-[var(--chip-hover)] cursor-pointer">{emoji}</button>
          ))}
        </div>
      )}
      {!!reacts?.length && (
        <div className="flex flex-wrap gap-1">
          {reacts.map(({ emoji, names }) => (
            <button
              key={emoji}
              type="button"
              onClick={() => pick(emoji)}
              title={names.join(', ')}
              aria-label={`${emoji} from ${names.join(', ')}`}
              aria-pressed={names.includes(mine)}
              className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums cursor-pointer ${names.includes(mine) ? 'border-[var(--link)] bg-[var(--chip)]' : 'border-transparent bg-[var(--chip)] hover:bg-[var(--chip-hover)]'}`}
            >
              <span className="text-sm leading-none">{emoji}</span>{names.length > 1 && names.length}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
