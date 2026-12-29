// Your reactions on this device: which ones, how the bar looks and where it stands.
import { DEFAULT_EMOJIS, oneEmoji } from '@sang/moments/emojis';
import { kept, oneOf, onOff } from '../../app/kept.ts';
import { type BarPlace, readPlace } from './barPlace.ts';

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
  /** Everyone's reactions show over the film. */
  show: boolean;
  /** So do the glow and the special effects. */
  effects: boolean;
}

export const reactionSettings = kept<ReactionSettings>('sang-reactions', (was) => ({
  emojis: readEmojis(was.emojis),
  size: oneOf(BAR_SIZES, was.size, 'md'),
  opacity: oneOf(BAR_OPACITIES, was.opacity, 'medium'),
  place: readPlace(was.place),
  bar: onOff(was.bar, true),
  show: onOff(was.show, true),
  effects: onOff(was.effects, true),
}));

function readEmojis(list: unknown): readonly string[] {
  if (!Array.isArray(list) || !list.length || !list.every((e) => oneEmoji(e) === e)) return DEFAULT_EMOJIS;
  return [...new Set(list as string[])];
}

export const resetReactions = () => reactionSettings.set({ emojis: DEFAULT_EMOJIS });
