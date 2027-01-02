// Your reactions on this device: which ones, how the bar looks and where it stands.
import { createStore } from '@sang/kit';
import { ADDED_LATER, DEFAULT_EMOJIS, EMOJI_CHOICES, oneEmoji } from '@sang/moments/emojis';
import { type BarPlace, readPlace } from './barPlace.ts';
import { kept, oneOf, onOff } from './kept.ts';

export const BAR_SIZES = ['sm', 'md', 'lg'] as const;
export const BAR_OPACITIES = ['subtle', 'medium', 'solid'] as const;
export type BarSize = (typeof BAR_SIZES)[number];
export type BarOpacity = (typeof BAR_OPACITIES)[number];

export interface ReactionSettings {
  /** Those on the bar, in order, each once. The first eight are on the keyboard. */
  emojis: readonly string[];
  /** The whole list they are picked from, in order. One that's taken off the bar keeps its place in it. */
  list: readonly string[];
  /** How many times Sang had got new emojis when this was kept: those after it aren't in that list yet. */
  had: number;
  size: BarSize;
  opacity: BarOpacity;
  place: BarPlace;
  /** The bar over the film is out. */
  bar: boolean;
}

const each = (list: unknown): string[] | null =>
  Array.isArray(list) && list.length > 0 && list.every((e) => oneEmoji(e) === e) ? [...new Set<string>(list)] : null;

/** Before there was one list, only the bar was kept: its emojis come first, and then all others there are. */
const listOf = (bar: readonly string[]) => [...new Set([...bar, ...EMOJI_CHOICES])];

/** What is the same on all of someone's devices. */
export type OfEmojis = Pick<ReactionSettings, 'emojis' | 'list'>;
export const DEFAULTS: OfEmojis = { emojis: DEFAULT_EMOJIS, list: listOf(DEFAULT_EMOJIS) };

export function readEmojis(bar: unknown, list: unknown, had?: unknown): OfEmojis {
  const on = each(bar) ?? DEFAULT_EMOJIS;
  const kept = each(list);
  const all = kept && [...new Set([...kept, ...ADDED_LATER.slice(Number(had) || 0).flat()])];
  if (!all || !on.every((e) => all.includes(e))) return { emojis: on, list: listOf(on) };
  return { emojis: all.filter((e) => on.includes(e)), list: all };
}

export const reactionSettings = kept<ReactionSettings>('sang-reactions', (was) => ({
  ...readEmojis(was.emojis, was.list, was.had),
  had: ADDED_LATER.length,
  size: oneOf(BAR_SIZES, was.size, 'md'),
  opacity: oneOf(BAR_OPACITIES, was.opacity, 'medium'),
  place: readPlace(was.place),
  bar: onOff(was.bar, true),
}));

/** The row of them over the box you write in is out. */
export const chatRow = createStore(false);

export const resetReactions = () => reactionSettings.set(DEFAULTS);
