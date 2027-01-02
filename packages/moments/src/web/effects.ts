// Which special effect a run of reactions sets off, from what everyone in the room
// sent. One tap alone sets off none: it floats up as always. stage.ts draws them.
// Every number here was tuned by hand; the tests hold them.
import type { ReactionSize } from '@sang/protocol/room';

export type Effect =
  | { kind: 'collect'; emojis: string[] } // hearts, going into the bubble instead of floating
  | { kind: 'together'; emoji: string }
  | { kind: 'shake' }
  | { kind: 'flame' }
  | { kind: 'applause' }
  | { kind: 'dim'; sad: boolean }
  | { kind: 'popcorn' }
  | { kind: 'confetti' }
  | { kind: 'kisses' }
  | { kind: 'ghost'; emoji: string }
  | { kind: 'snow' }
  | { kind: 'rain' }
  | { kind: 'stars' }
  | { kind: 'heartbreak' } // it splits in two
  | { kind: 'six' }; // a ball hit across the film

/** The hearts burst this long after the last one. */
export const HEARTS_QUIET = 700;
const FAST_TAPS = 5;
const FAST_MS = 1600;
const FEW_TAPS = 3;
const LAUGHS = 6;
const TOGETHER_MS = 1500;
/** A big or a huge one counts as this many taps. */
const TAPS = { 1: 1, 2: 2, 3: FAST_TAPS } as const;
/** The least time between two of the same. */
const REST = {
  shake: 2500,
  applause: 1100,
  dim: 2500,
  together: 3000,
  popcorn: 1800,
  confetti: 1800,
  kisses: 1800,
  ghost: 4500,
  snow: 2500,
  rain: 1800,
  stars: 1800,
  heartbreak: 1800,
  six: 1800,
};
type Resting = keyof typeof REST;

const HEARTS = new Set([
  '❤️',
  '❤',
  '🧡',
  '💛',
  '💚',
  '💙',
  '🩵',
  '💜',
  '🖤',
  '🤍',
  '🤎',
  '🩷',
  '💖',
  '💗',
  '💓',
  '💕',
  '💞',
  '💘',
  '💝',
  '🫶',
  '❤️‍🔥',
]);
const LAUGHING = new Set(['😂', '🤣', '😆', '😹']);
const CRYING = new Set(['😭', '😢', '🥺', '😿']);
const PARTY = new Set(['🎉', '🥳', '🎊', '🏆']);
const KISSES = new Set(['😘', '💋', '😗', '😚', '😙']);
const SPOOKY = new Set(['👻', '💀', '☠️', '🎃']);
const SHOCKED = new Set(['😱', '😨', '😳', '😮', '😲', '😧', '🤯', '🙀']);
/** These have an effect of their own, from the third fast one. A phone's keyboard may leave out the last, unseen sign. */
const OWN: Readonly<Record<string, 'popcorn' | 'snow' | 'rain' | 'stars' | 'heartbreak' | 'six'>> = {
  '🍿': 'popcorn',
  '❄️': 'snow',
  '❄': 'snow',
  '🌧️': 'rain',
  '🌧': 'rain',
  '⭐': 'stars',
  '💔': 'heartbreak',
  '🏏': 'six',
};

/** A run of this one may need what stage.ts fetches. */
export const isFetched = (emoji: string) => (emoji in OWN && emoji !== '🍿') || GLOWS[emoji] === 'fire';

/** A reaction as it arrived. `from` and `people` name people, not devices. */
export interface Tap {
  emoji: string;
  from: string;
  size: ReactionSize;
  at: number;
}

export function createEffects(): (tap: Tap, people: readonly string[]) => Effect[] {
  let taps: Tap[] = [];
  const last: Partial<Record<Resting, number>> = {};
  let heartAt = -Infinity;
  let collecting = false;

  return (tap, people) => {
    const { emoji, at } = tap;
    taps = [...taps.filter((t) => at - t.at <= FAST_MS), ...Array.from({ length: TAPS[tap.size] }, () => tap)];
    const of = (set: ReadonlySet<string>) => taps.filter((t) => set.has(t.emoji));
    const same = taps.filter((t) => t.emoji === emoji).length;
    const rested = (kind: Resting) => {
      if (at - (last[kind] ?? -Infinity) < REST[kind]) return false;
      last[kind] = at;
      return true;
    };
    const out: Effect[] = [];

    const lately = new Set(taps.filter((t) => t.emoji === emoji && at - t.at <= TOGETHER_MS).map((t) => t.from));
    if (people.length > 1 && people.every((id) => lately.has(id)) && rested('together'))
      out.push({ kind: 'together', emoji });

    // These wait while the big burst of `together` is on.
    const few = (kind: Resting, n: number) =>
      n >= FEW_TAPS && at - (last.together ?? -Infinity) > TOGETHER_MS && rested(kind);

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
      if (laughs.length >= LAUGHS && new Set(laughs.map((t) => t.from)).size > 1 && rested('shake'))
        out.push({ kind: 'shake' });
    } else if (emoji === '🔥') {
      if (same >= FAST_TAPS) out.push({ kind: 'flame' }); // each more keeps it burning
    } else if (emoji === '👏') {
      if (same >= FAST_TAPS && rested('applause')) out.push({ kind: 'applause' });
    } else if (CRYING.has(emoji) || SHOCKED.has(emoji)) {
      const sad = CRYING.has(emoji);
      if (of(sad ? CRYING : SHOCKED).length > 1 && rested('dim')) out.push({ kind: 'dim', sad });
    } else if (PARTY.has(emoji)) {
      if (few('confetti', of(PARTY).length)) out.push({ kind: 'confetti' });
    } else if (KISSES.has(emoji)) {
      if (few('kisses', of(KISSES).length)) out.push({ kind: 'kisses' });
    } else if (SPOOKY.has(emoji)) {
      if (few('ghost', of(SPOOKY).length)) out.push({ kind: 'ghost', emoji });
    } else {
      const own = OWN[emoji];
      if (own && few(own, same)) out.push({ kind: own });
    }
    return out;
  };
}

/** A glow at the film's edges, for these. */
export type Glow = 'heart' | 'kiss' | 'fire' | 'party';
export const GLOWS: Readonly<Record<string, Glow>> = {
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
