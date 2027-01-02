// The room's queue: what is on now, what comes after it, and what was on before.
// Videos are named by id, never by place, so two people changing it at once each change what they meant to.
import { QUEUE_MAX, type QueueItem, type QueueState, SHARED } from '@sang/protocol';

export const emptyQueue = (): QueueState => ({ now: null, items: [], earlier: [] });

/** Where the next film comes from: the queue, further up in it, or somewhere else. */
export type From = { from: 'new' } | { from: 'queue'; id: string } | { from: 'earlier'; id: string };

const newest = (list: QueueItem[]) => list.slice(-QUEUE_MAX);
const without = (list: QueueItem[], id: string) => list.filter((x) => x.id !== id);

/** How many of `n` more there is room for. */
export const fits = (q: QueueState, n: number) => Math.min(n, QUEUE_MAX - q.items.length);

export const add = (q: QueueState, items: QueueItem[], first = false): QueueState => {
  const more = items.slice(0, fits(q, items.length));
  return { ...q, items: first ? [...more, ...q.items] : [...q.items, ...more] };
};

export const remove = (q: QueueState, id: string): QueueState => ({
  ...q,
  items: without(q.items, id),
  earlier: without(q.earlier, id),
});

/** Puts one before another, or last. As it was if either is gone. */
export function move(q: QueueState, id: string, before: string | null): QueueState {
  const item = q.items.find((x) => x.id === id);
  const rest = without(q.items, id);
  const at = before === null ? rest.length : rest.findIndex((x) => x.id === before);
  return item && at >= 0 ? { ...q, items: rest.toSpliced(at, 0, item) } : q;
}

export const clear = (q: QueueState): QueueState => ({ ...q, items: [], earlier: [] });

/** The rest of a playlist, around what is on. What waited already comes after it, what was on already before it. */
export function around(q: QueueState, items: QueueItem[], earlier: QueueItem[]): QueueState {
  const keys = new Set([...items, ...earlier, ...(q.now ? [q.now] : [])].map((x) => x.key));
  const others = (list: QueueItem[]) => list.filter((x) => !keys.has(x.key));
  return add({ ...q, items: others(q.items), earlier: newest([...others(q.earlier), ...earlier]) }, items, true);
}

/**
 * `item` is on now. What was on goes to the earlier ones, once each. Within the queue the order stays as it is, and only
 * which one is on changes: what lies before it is earlier, what lies after it still waits.
 */
export function goTo(q: QueueState, item: QueueItem, how: From): QueueState {
  if (how.from === 'earlier') {
    const at = q.earlier.findIndex((x) => x.id === how.id);
    if (at >= 0) {
      const after = [...q.earlier.slice(at + 1), ...(q.now ? [q.now] : []), ...q.items];
      return { now: item, items: after.slice(0, QUEUE_MAX), earlier: q.earlier.slice(0, at) };
    }
  }
  const passed =
    how.from === 'queue'
      ? q.items.slice(
          0,
          Math.max(
            0,
            q.items.findIndex((x) => x.id === how.id),
          ),
        )
      : [];
  // A film shared from a device can't be opened again.
  const was = q.now && q.now.key !== item.key && !q.now.key.startsWith(SHARED) ? [q.now] : [];
  const before = [...was, ...passed.filter((x) => x.key !== item.key && x.key !== was[0]?.key)];
  const earlier = q.earlier.filter((x) => x.key !== item.key && !before.some((b) => b.key === x.key));
  return {
    now: item,
    items: how.from === 'queue' ? without(q.items.slice(passed.length), how.id) : q.items,
    earlier: newest([...earlier, ...before]),
  };
}
