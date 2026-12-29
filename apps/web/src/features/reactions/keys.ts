// Shift and 1 to 8 send your first eight reactions.
import type { ReactionSettings } from './settings.ts';

const ON_KEYS = 8;

export function reactionOfKey(
  e: Pick<KeyboardEvent, 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'repeat'>,
  { emojis }: Pick<ReactionSettings, 'emojis'>,
): string | null {
  if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return null;
  const place = /^Digit([1-9])$/.exec(e.code);
  return place ? (emojis.slice(0, ON_KEYS)[Number(place[1]) - 1] ?? null) : null;
}
