export const DEFAULT_EMOJIS = ['😂', '😍', '😱', '😭', '🔥', '👏', '❤️', '🍿'] as const;
export const EXTRA_EMOJIS = ['😘', '💋', '🤯', '🥳', '💀', '👀', '🫶', '🎉'] as const;
export const EMOJI_CHOICES = [
  '😂', '🤣', '😍', '🥰', '😘', '💋', '😊', '😁', '😎', '🤩', '🥳', '😮', '😱', '😨', '😳', '🤯',
  '😭', '😢', '🥺', '😡', '🤬', '😴', '🥱', '🤔', '🙄', '😬', '🤮', '💀', '👻', '👀', '🙈', '🙌',
  '👏', '👍', '👎', '🙏', '💪', '🤝', '✌️', '❤️', '💔', '🫶', '💯', '🔥', '✨', '⭐', '🎉', '🍿',
  '🥤', '🍕', '🎬', '🏆', '⚽', '🏏', '🐐', '🤡', '💩',
] as const;

export type EmojiFxKind = 'heart' | 'kiss' | 'fire' | 'party';

export const EMOJI_FX: Record<string, EmojiFxKind> = {
  '❤️': 'heart',
  '😍': 'heart',
  '🥰': 'heart',
  '🫶': 'heart',
  '😘': 'kiss',
  '💋': 'kiss',
  '🔥': 'fire',
  '🤯': 'fire',
  '🎉': 'party',
  '👏': 'party',
  '🥳': 'party',
};

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;

export function oneEmoji(text: string): string | null {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s || s.length > 32 || /[\p{L}\p{N}]/u.test(s.replace(/[#*0-9]\uFE0F?\u20E3/gu, ''))) return null;
  if (graphemes && [...graphemes.segment(s)].length !== 1) return null;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s) ? s : null;
}
