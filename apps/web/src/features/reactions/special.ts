// Emojis that do something on this phone when they're tapped, instead of being sent. Held, they're sent as any other.
import { createStore } from '@sang/kit';
import { native } from '@/app/native.ts';

const WHAT = {
  '🔦': 'torch',
  '🔉': 'softer',
  '🔊': 'louder',
  '🔅': 'dimmer',
  '🔆': 'brighter',
  '💡': 'light',
  '⏳': 'downloads',
  '📍': 'moment',
  '⏪': 'again',
  '🔖': 'mark',
  '🫥': 'faces',
  '🗣': 'hear',
} as const;
export type Special = (typeof WHAT)[keyof typeof WHAT];

/** With or without the sign that asks for a picture rather than a letter, as keyboards differ in it. */
export const specialOf = (emoji: string): Special | null =>
  (WHAT as Partial<Record<string, Special>>)[emoji.replaceAll('\uFE0F', '')] ?? null;

/** A browser can't reach a phone's light or its brightness, so those aren't shown there. */
export function worksHere(emoji: string): boolean {
  const what = specialOf(emoji);
  if (what === 'torch') return native().torch !== null;
  return (what !== 'dimmer' && what !== 'brighter') || native().levels !== null;
}

/** `shown` was put in order where some of `all` can't be seen. Those go back behind the one each of them came after. */
export function weave(shown: readonly string[], all: readonly string[], unseen: (emoji: string) => boolean): string[] {
  const next = [...shown];
  all.forEach((emoji, i) => {
    if (!unseen(emoji) || next.includes(emoji)) return;
    const before = all.slice(0, i).findLast((e) => next.includes(e));
    next.splice(before === undefined ? 0 : next.indexOf(before) + 1, 0, emoji);
  });
  return next;
}

/** On this device only, until they leave the room. */
export const own = {
  /** Soft light round the film, for a face in the dark. */
  light: createStore(false),
  /** The call's circles are out of sight. The call goes on. */
  noFaces: createStore(false),
  /** The film is far softer, to hear the others. */
  hear: createStore(false),
};
let changed = false;
export function changeBrightness(by: 1 | -1) {
  changed = true;
  native().levels?.brightness(by);
}
/** The phone's own again: when they leave the film. */
export function putBackBrightness() {
  if (changed) native().levels?.brightness(0);
  changed = false;
}

export function forgetOwn() {
  for (const store of Object.values(own)) store.set(false);
  putBackBrightness();
}
