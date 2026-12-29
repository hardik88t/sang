// The reactions a film got in this room, by place: [second, emoji, how many]. The
// room keeps them, and the page shows them over the seek bar.
export type Mark = readonly [second: number, emoji: string, count: number];
export interface FilmMarks { readonly film: string; readonly list: readonly Mark[] }

/** The same emoji this close together is one mark. */
export const MARK_SECS = 5;
/** Past this many the smallest one goes. */
export const MARKS_KEEP = 300;

export function withMark(marks: FilmMarks | null, film: string, at: number, emoji: string): FilmMarks {
  const list = marks?.film === film ? marks.list : [];
  const second = Math.floor(at / MARK_SECS) * MARK_SECS;
  const had = list.findIndex((m) => m[0] === second && m[1] === emoji);
  if (had >= 0) return { film, list: list.map((m, i) => (i === had ? [m[0], m[1], m[2] + 1] : m)) };
  const smallest = list.reduce((low, m, i) => (m[2] < list[low]![2] ? i : low), 0);
  return { film, list: [...(list.length < MARKS_KEEP ? list : list.filter((_, i) => i !== smallest)), [second, emoji, 1]] };
}

const SLOTS = 24;
const MOST = 10;

/** What to show over the seek bar: the bar in pieces, the top emoji of each, and only the pieces with the most reactions. */
export function seekMarks(list: readonly Mark[], duration: number, slots = SLOTS, most = MOST): { pct: number; emoji: string }[] {
  if (!(duration > 0)) return [];
  const pieces = new Map<number, Map<string, number>>();
  for (const [second, emoji, count] of list) {
    if (second > duration) continue;
    const slot = Math.min(slots - 1, Math.floor((second / duration) * slots));
    let piece = pieces.get(slot);
    if (!piece) pieces.set(slot, piece = new Map());
    piece.set(emoji, (piece.get(emoji) ?? 0) + count);
  }
  return [...pieces]
    .map(([slot, piece]) => {
      const byCount = [...piece].sort((a, b) => b[1] - a[1]);
      return { slot, emoji: byCount[0]![0], total: byCount.reduce((sum, [, n]) => sum + n, 0) };
    })
    .sort((a, b) => b.total - a.total || a.slot - b.slot)
    .slice(0, most)
    .sort((a, b) => a.slot - b.slot)
    .map(({ slot, emoji }) => ({ pct: ((slot + 0.5) / slots) * 100, emoji }));
}
