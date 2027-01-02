// What the queue's list shows and what it asks for.

import { type QueueItem, type QueueState, SHARED } from '@sang/protocol';
import { t } from '@sang/words';

/** The rows with one moved, as it will be once the room agrees. */
export function moved<T>(rows: readonly T[], from: number, to: number): T[] {
  const next = [...rows];
  const [row] = next.splice(from, 1);
  if (row !== undefined) next.splice(to, 0, row);
  return next;
}

/** Which one it now stands before. null: it is the last. */
export const beforeOf = (rows: readonly QueueItem[], at: number): string | null => rows[at + 1]?.id ?? null;

/** Whether two lists hold the same entries, in any order. If not, the room has changed it in the meantime. */
export const sameEntries = (a: readonly QueueItem[], b: readonly QueueItem[]): boolean =>
  a.length === b.length && a.every((row) => b.some((other) => other.id === row.id));

export const byWhom = (item: QueueItem, me: string): string =>
  item.by.account === me ? t('Added by you') : t('Added by {name}', { name: item.by.name });

/** How far a row pulled aside has to go, or how quickly, to be taken out. */
export const goesOut = (dx: number, ms: number, width: number): boolean =>
  Math.abs(dx) > width * 0.38 || (Math.abs(dx) > 40 && Math.abs(dx) / Math.max(1, ms) > 0.6);

/** All of it, in its order. */
export const rowsOf = ({ earlier, now, items }: QueueState): QueueItem[] => [
  ...earlier,
  ...(now ? [now] : []),
  ...items,
];

/** What a playlist can keep of it, each once. Not what comes from someone's device. */
export function keepable(queue: QueueState): { keys: string[]; left: number } {
  const all = [...new Set(rowsOf(queue).map((item) => item.key))];
  const keys = all.filter((key) => !key.startsWith(SHARED));
  return { keys, left: all.length - keys.length };
}
