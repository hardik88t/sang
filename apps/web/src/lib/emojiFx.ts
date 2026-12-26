// Which special effect a run of reactions sets off, from what everyone in the
// room sent. One tap alone sets off none: it floats up as always.
// emojiStage.ts draws them.
export type EmojiEffect =
  | { kind: 'collect'; emojis: string[] } // hearts, going into the bubble instead of floating
  | { kind: 'together'; emoji: string }
  | { kind: 'shake' }
  | { kind: 'flame' }
  | { kind: 'applause' }
  | { kind: 'dim'; sad: boolean }
  | { kind: 'popcorn' }
  | { kind: 'confetti' }
  | { kind: 'kisses' }
  | { kind: 'ghost'; emoji: string };

/** The hearts burst this long after the last one. */
export const HEARTS_QUIET = 700;
const FAST_TAPS = 5;
const FAST_MS = 1600;
const FEW_TAPS = 3;
const LAUGHS = 6;
const TOGETHER_MS = 1500;
// The least time between two of the same.
const REST = { shake: 2500, applause: 1100, dim: 2500, together: 3000, popcorn: 1800, confetti: 1800, kisses: 1800, ghost: 4500 };

const HEARTS = new Set(['❤️', '❤', '🧡', '💛', '💚', '💙', '🩵', '💜', '🖤', '🤍', '🤎', '🩷', '💖', '💗', '💓', '💕', '💞', '💘', '💝', '🫶', '❤️‍🔥']);
const LAUGHING = new Set(['😂', '🤣', '😆', '😹']);
const CRYING = new Set(['😭', '😢', '🥺', '😿']);
const PARTY = new Set(['🎉', '🥳', '🎊', '🏆']);
const KISSES = new Set(['😘', '💋', '😗', '😚', '😙']);
const SPOOKY = new Set(['👻', '💀', '☠️', '🎃']);
const SHOCKED = new Set(['😱', '😨', '😳', '😮', '😲', '😧', '🤯', '🙀']);

export function createEmojiFx() {
  let taps: { emoji: string; from: number; at: number }[] = [];
  const last: Partial<Record<keyof typeof REST, number>> = {};
  let heartAt = -Infinity;
  let collecting = false;

  /** A reaction arrived. `people`: everyone in the room now. `size`: a big one (held down) counts as several taps. */
  return function push(emoji: string, from: number, people: number[], at: number, size = 1): EmojiEffect[] {
    const count = size === 3 ? FAST_TAPS : size === 2 ? 2 : 1;
    taps = [...taps.filter((t) => at - t.at <= FAST_MS), ...Array.from({ length: count }, () => ({ emoji, from, at }))];
    const out: EmojiEffect[] = [];
    const rested = (kind: keyof typeof REST) => {
      if (at - (last[kind] ?? -Infinity) < REST[kind]) return false;
      last[kind] = at;
      return true;
    };
    const of = (set: Set<string>) => taps.filter((t) => set.has(t.emoji));
    const senders = (list: typeof taps) => new Set(list.map((t) => t.from)).size;

    const same = new Set(taps.filter((t) => t.emoji === emoji && at - t.at <= TOGETHER_MS).map((t) => t.from));
    if (people.length > 1 && people.every((id) => same.has(id)) && rested('together')) out.push({ kind: 'together', emoji });

    // These wait while the big burst of `together` is on.
    const few = (kind: 'popcorn' | 'confetti' | 'kisses' | 'ghost', n: number) => n >= FEW_TAPS && at - (last.together ?? -Infinity) > TOGETHER_MS && rested(kind);

    if (HEARTS.has(emoji)) {
      if (at - heartAt > HEARTS_QUIET) collecting = false;
      heartAt = at;
      const hearts = of(HEARTS);
      if (collecting) out.push({ kind: 'collect', emojis: [emoji] });
      else if (hearts.length >= FAST_TAPS) {
        collecting = true;
        out.push({ kind: 'collect', emojis: hearts.map((t) => t.emoji) });
      }
    } else if (LAUGHING.has(emoji)) {
      const laughs = of(LAUGHING);
      if (laughs.length >= LAUGHS && senders(laughs) > 1 && rested('shake')) out.push({ kind: 'shake' });
    } else if (emoji === '🔥') {
      // Each more keeps it burning.
      if (taps.filter((t) => t.emoji === emoji).length >= FAST_TAPS) out.push({ kind: 'flame' });
    } else if (emoji === '👏') {
      if (taps.filter((t) => t.emoji === emoji).length >= FAST_TAPS && rested('applause')) out.push({ kind: 'applause' });
    } else if (CRYING.has(emoji) || SHOCKED.has(emoji)) {
      const sad = CRYING.has(emoji);
      if (of(sad ? CRYING : SHOCKED).length > 1 && rested('dim')) out.push({ kind: 'dim', sad });
    } else if (emoji === '🍿') {
      if (few('popcorn', taps.filter((t) => t.emoji === emoji).length)) out.push({ kind: 'popcorn' });
    } else if (PARTY.has(emoji)) {
      if (few('confetti', of(PARTY).length)) out.push({ kind: 'confetti' });
    } else if (KISSES.has(emoji)) {
      if (few('kisses', of(KISSES).length)) out.push({ kind: 'kisses' });
    } else if (SPOOKY.has(emoji)) {
      if (few('ghost', of(SPOOKY).length)) out.push({ kind: 'ghost', emoji });
    }
    return out;
  };
}
