import { chatRow, type ReactionSettings, reactionSettings } from './settings.ts';
import { worksHere } from './special.ts';

const ON_KEYS = 8;

type Pressed = Pick<KeyboardEvent, 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'repeat'>;

/** Shift and 1 to 8 are your first eight reactions. */
export function reactionOfKey(e: Pressed, { emojis }: Pick<ReactionSettings, 'emojis'>): string | null {
  if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return null;
  const place = /^Digit([1-9])$/.exec(e.code);
  return place ? (emojis.filter(worksHere).slice(0, ON_KEYS)[Number(place[1]) - 1] ?? null) : null;
}

/** Those, and `r` for the bar over the film, or for the chat's row (`row`). Returns how to stop. */
export function listenForReactionKeys(send: (emoji: string) => void, row: boolean): () => void {
  const press = (e: KeyboardEvent) => {
    if ((e.target as Element | null)?.closest?.('input, textarea, [contenteditable]')) return;
    const emoji = reactionOfKey(e, reactionSettings.get());
    if (emoji) send(emoji);
    else if (e.key === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
      if (row) chatRow.set(!chatRow.get());
      else reactionSettings.set({ bar: !reactionSettings.get().bar });
    } else return;
    e.preventDefault();
  };
  addEventListener('keydown', press);
  return () => removeEventListener('keydown', press);
}
