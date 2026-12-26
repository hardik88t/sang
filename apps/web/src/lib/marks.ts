// The reactions a film got in this room, by second: [[second, emoji, how many]].
// room.js keeps them and sends them on coming in; each new reaction says where it was.
export type Mark = [second: number, emoji: string, count: number];
export interface FilmMarks { movie: string; list: Mark[] }

const MARK_SECS = 5;   // as in room.js

export function withReaction(marks: FilmMarks | null, movie: unknown, at: unknown, emoji: string): FilmMarks | null {
  if (typeof movie !== 'string' || typeof at !== 'number') return marks;
  const list = marks?.movie === movie ? marks.list : [];
  const sec = Math.floor(at / MARK_SECS) * MARK_SECS;
  const i = list.findIndex((m) => m[0] === sec && m[1] === emoji);
  return { movie, list: i < 0 ? [...list, [sec, emoji, 1]] : list.map((m, j) => (j === i ? [m[0], m[1], m[2] + 1] : m)) };
}

/** What to show over the seek bar: the bar in `slots` pieces, the top emoji of each, and only the `most` with the most reactions. */
export function seekMarks(list: Mark[], duration: number, slots = 24, most = 10): Array<{ pct: number; emoji: string }> {
  if (!(duration > 0)) return [];
  const bins = new Map<number, Map<string, number>>();
  for (const [sec, emoji, n] of list) {
    if (sec > duration) continue;
    const slot = Math.min(slots - 1, Math.floor((sec / duration) * slots));
    const bin = bins.get(slot) || bins.set(slot, new Map()).get(slot)!;
    bin.set(emoji, (bin.get(emoji) || 0) + n);
  }
  return [...bins]
    .map(([slot, bin]) => ({ slot, total: [...bin.values()].reduce((a, b) => a + b, 0), emoji: [...bin].sort((a, b) => b[1] - a[1])[0]![0] }))
    .sort((a, b) => b.total - a.total || a.slot - b.slot)
    .slice(0, most)
    .sort((a, b) => a.slot - b.slot)
    .map(({ slot, emoji }) => ({ pct: ((slot + 0.5) / slots) * 100, emoji }));
}
