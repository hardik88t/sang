// Your reactions on this device: which ones, how the bar looks and where it stands.
import { createStore } from '@sang/kit';
import { DEFAULT_EMOJIS, oneEmoji } from '@sang/moments/emojis';
import { type BarPlace, readPlace } from './barPlace.ts';
import { kept, oneOf, onOff } from './kept.ts';

export const BAR_SIZES = ['sm', 'md', 'lg'] as const;
export const BAR_OPACITIES = ['subtle', 'medium', 'solid'] as const;
export type BarSize = (typeof BAR_SIZES)[number];
export type BarOpacity = (typeof BAR_OPACITIES)[number];

export interface ReactionSettings {
  /** In order, each once. The first eight are on the keyboard. */
  emojis: readonly string[];
  size: BarSize;
  opacity: BarOpacity;
  place: BarPlace;
  /** The bar over the film is out. */
  bar: boolean;
}

export const reactionSettings = kept<ReactionSettings>('sang-reactions', (was) => ({
  emojis: readEmojis(was.emojis),
  size: oneOf(BAR_SIZES, was.size, 'md'),
  opacity: oneOf(BAR_OPACITIES, was.opacity, 'medium'),
  place: readPlace(was.place),
  bar: onOff(was.bar, true),
}));

function readEmojis(list: unknown): readonly string[] {
  if (!Array.isArray(list) || !list.length || !list.every((e) => oneEmoji(e) === e)) return DEFAULT_EMOJIS;
  return [...new Set(list as string[])];
}

/** The row of them over the box you write in is out. */
export const chatRow = createStore(false);

export const resetReactions = () => reactionSettings.set({ emojis: DEFAULT_EMOJIS });
