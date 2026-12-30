// The keyboard. A key with Ctrl, Cmd or Alt belongs to the browser, and one
// typed into a field belongs to the field.
import { SPEEDS } from '@sang/protocol';
import type { Phrase } from '@sang/words';

export type KeyMeans =
  | { do: 'toggle' }
  | { do: 'by'; secs: number }
  /** One speed slower or faster. */
  | { do: 'speed'; way: -1 | 1 }
  | { do: 'volume'; by: number }
  | { do: 'part'; of: number }
  | { do: 'reaction'; n: number }
  | {
      do:
        | 'captions'
        | 'mute'
        | 'fullscreen'
        | 'cinema'
        | 'mini'
        | 'small'
        | 'emojis'
        | 'chat'
        | 'add'
        | 'help'
        | 'next';
    };

export interface Key {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** For the list of keys. They're called what stands on them, in every language. */
export const KEYS: ReadonlyArray<readonly [keys: string, means: Phrase]> = [
  ['Space, K', 'Play or pause'],
  ['J, L', '10 seconds back, on'],
  ['← →', '5 seconds back, on'],
  ['↑ ↓', 'Louder, quieter'],
  ['< >', 'Slower, faster, for everyone'],
  ['0 – 9', 'To that tenth of the video'],
  ['N', 'Next in the queue'],
  ['C', 'Captions'],
  ['M', 'Mute'],
  ['F', 'Full screen'],
  ['T', 'Wide picture'],
  ['I', 'Mini player'],
  ['P', 'Picture-in-picture'],
  ['R', 'Emojis'],
  ['Shift + 1 – 8', 'Send that emoji'],
  ['Shift + C', 'Chat'],
  ['/', 'Add videos'],
  ['?', 'This list'],
];

const PLAIN: Record<string, KeyMeans> = {
  ' ': { do: 'toggle' },
  k: { do: 'toggle' },
  j: { do: 'by', secs: -10 },
  l: { do: 'by', secs: 10 },
  arrowleft: { do: 'by', secs: -5 },
  arrowright: { do: 'by', secs: 5 },
  arrowup: { do: 'volume', by: 0.05 },
  arrowdown: { do: 'volume', by: -0.05 },
  c: { do: 'captions' },
  m: { do: 'mute' },
  f: { do: 'fullscreen' },
  t: { do: 'cinema' },
  i: { do: 'mini' },
  p: { do: 'small' },
  r: { do: 'emojis' },
  n: { do: 'next' },
  '/': { do: 'add' },
};

export function whatKey(e: Key): KeyMeans | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === '?') return { do: 'help' };
  if (e.key === '<') return { do: 'speed', way: -1 };
  if (e.key === '>') return { do: 'speed', way: 1 };
  const digit = /^Digit(\d)$/.exec(e.code)?.[1];
  if (e.shiftKey) {
    if (digit && digit >= '1' && digit <= '8') return { do: 'reaction', n: Number(digit) - 1 };
    return e.key.toLowerCase() === 'c' ? { do: 'chat' } : null;
  }
  if (digit) return { do: 'part', of: Number(digit) / 10 };
  return PLAIN[e.key.toLowerCase()] ?? null;
}

/** One step slower or faster. The same speed when there's none. */
export function nextSpeed(rate: number, way: -1 | 1): (typeof SPEEDS)[number] {
  const at = SPEEDS.findIndex((s) => s >= rate - 0.001);
  return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (at < 0 ? SPEEDS.length - 1 : at) + way))] ?? 1;
}

/** Is this press for something on the page and not for the film? */
export function typedElsewhere(target: EventTarget | null, key: string): boolean {
  const el = target as Element | null;
  if (!el?.closest) return false;
  if (el.closest('input:not([type=range]), textarea, select, [contenteditable=""], [contenteditable=true]'))
    return true;
  // Space and Enter press the button they're on; arrows move the slider they're on, or a menu.
  if (key === ' ') return Boolean(el.closest('button, a, [role=button], [role=menuitem], [role=option], summary'));
  return (
    key.startsWith('Arrow') &&
    Boolean(
      el.closest(
        'input, [role=slider], [role=menu], [role=listbox], [role=tablist], [role=radiogroup], [data-own-keys]',
      ),
    )
  );
}
