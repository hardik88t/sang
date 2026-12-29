import { useSyncExternalStore } from 'react';
import { whenQuiet } from './quiet.ts';

type Kind = 'face' | 'room';
let draw: ((kind: Kind, seed: string) => string) | null = null;
let asked = false;
const drawn = new Map<string, string>();
const listeners = new Set<() => void>();

function ask() {
  if (asked) return;
  asked = true;
  // A letter stands in until then: the drawing code is a third of what Home needs, and not needed to use it.
  whenQuiet(() =>
    import('./avatars/draw.ts').then(
      (m) => {
        draw = m.draw;
        for (const tell of listeners) tell();
      },
      () => {
        asked = false; // offline before it was ever loaded: the letter stays, and the next one asks again
      },
    ),
  );
}

function uri(kind: Kind, name: string): string | null {
  if (!draw) return null;
  const seed = name.trim().toLowerCase() || kind;
  const key = `${kind}:${seed}`;
  let out = drawn.get(key);
  if (!out) {
    out = draw(kind, seed);
    drawn.set(key, out);
  }
  return out;
}

/** The picture for a name, or null while the drawing code is on its way. */
export function useAvatar(kind: Kind, name: string): string | null {
  return useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      ask();
      return () => listeners.delete(tell);
    },
    () => uri(kind, name),
    () => null,
  );
}
