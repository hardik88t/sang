// The reactions to choose from, and what counts as one emoji. The server and the
// page use the same.

/** The bar as it comes: the first eight are on the keyboard. */
export const DEFAULT_EMOJIS: readonly string[] = [
  '😂',
  '😍',
  '😱',
  '😭',
  '🔥',
  '👏',
  '❤️',
  '🍿',
  '😘',
  '💋',
  '🤯',
  '🥳',
  '💀',
  '👀',
  '🫶',
  '🎉',
];

/** More to choose from, since 2 January. */
const MORE: readonly string[] = [
  '😆',
  '😅',
  '😇',
  '😏',
  '🤭',
  '🤗',
  '😋',
  '😜',
  '🤓',
  '🧐',
  '😤',
  '😠',
  '😩',
  '😵',
  '🤐',
  '🫣',
  '🫠',
  '🫡',
  '🥹',
  '😔',
  '😌',
  '🤧',
  '🥵',
  '🥶',
  '😈',
  '👽',
  '🤖',
  '🎃',
  '👌',
  '🤌',
  '🤞',
  '🤙',
  '👊',
  '✋',
  '💅',
  '🤷',
  '🤦',
  '💃',
  '🕺',
  '👑',
  '💍',
  '💘',
  '💌',
  '🌹',
  '🌸',
  '🌈',
  '⚡',
  '💥',
  '🚀',
  '🎵',
  '🎸',
  '🎮',
  '🎂',
  '🍫',
  '🍔',
  '🍦',
  '🐶',
  '🐱',
  '🐼',
  '🦁',
  '🐍',
  '🪔',
  '🧿',
  '💎',
];

/** These do something on the phone of whoever taps them (features/reactions/special.ts). Held, they're sent like any other. */
export const SPECIAL: readonly string[] = ['🔦', '🔉', '🔊', '🔅', '🔆', '💡', '⏳', '📍', '⏪', '🔖', '🫥', '🗣️'];

export const EMOJI_CHOICES: readonly string[] = [
  '😂',
  '🤣',
  '😍',
  '🥰',
  '😘',
  '💋',
  '😊',
  '😁',
  '😎',
  '🤩',
  '🥳',
  '😮',
  '😱',
  '😨',
  '😳',
  '🤯',
  '😭',
  '😢',
  '🥺',
  '😡',
  '🤬',
  '😴',
  '🥱',
  '🤔',
  '🙄',
  '😬',
  '🤮',
  '💀',
  '👻',
  '👀',
  '🙈',
  '🙌',
  '👏',
  '👍',
  '👎',
  '🙏',
  '💪',
  '🤝',
  '✌️',
  '❤️',
  '💔',
  '🫶',
  '💯',
  '🔥',
  '✨',
  '⭐',
  '❄️',
  '🌧️',
  '🎉',
  '🍿',
  '🥤',
  '🍕',
  '🎬',
  '🏆',
  '⚽',
  '🏏',
  '🐐',
  '🤡',
  '💩',
  ...MORE,
  ...SPECIAL,
];

/** Choices that came after people could keep a list of their own. They go at its end, once: the newest last. */
export const ADDED_LATER: readonly (readonly string[])[] = [['❄️', '🌧️'], MORE, SPECIAL];

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;

/** A single picture, flag or keycap, or null. Never words. */
export function oneEmoji(text: unknown): string | null {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s || s.length > 32 || /[\p{L}\p{N}]/u.test(s.replace(/[#*0-9]\uFE0F?\u20E3/gu, ''))) return null;
  if (graphemes && [...graphemes.segment(s)].length !== 1) return null;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s) ? s : null;
}

/** Each emoji in a text, in order. Anything else in it is passed over. */
export function emojisIn(text: string): string[] {
  const parts = graphemes ? [...graphemes.segment(text)].map(({ segment }) => segment) : [text];
  return parts.flatMap((part) => oneEmoji(part) ?? []);
}
