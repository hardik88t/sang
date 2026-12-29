// The room's queue: what's on now, what comes after it, and what was on before.
// Videos are named by id, never by place, so two people changing it at once
// each change what they meant to.
import { QUEUE_MAX, type Item, type QueueItem } from './types';

export interface QueueState {
  now: QueueItem | null;
  items: QueueItem[];
  /** In the order they'd have played, the latest last. */
  earlier: QueueItem[];
}

export const emptyQueue = (): QueueState => ({ now: null, items: [], earlier: [] });

/** Where the next film comes from: the queue, further up in it, or somewhere else. */
export type From = { from: 'new' } | { from: 'queue'; id: string } | { from: 'earlier'; id: string };

const newest = (list: QueueItem[]) => list.slice(-QUEUE_MAX);
const without = (list: QueueItem[], id: string) => list.filter((x) => x.id !== id);

/** Whether there's room for `n` more, and how many fit. */
export const fits = (q: QueueState, n: number) => Math.min(n, QUEUE_MAX - q.items.length);

export const add = (q: QueueState, items: QueueItem[], first = false): QueueState => {
  const more = items.slice(0, fits(q, items.length));
  return { ...q, items: first ? [...more, ...q.items] : [...q.items, ...more] };
};

export const remove = (q: QueueState, id: string): QueueState => ({ ...q, items: without(q.items, id) });

/** Put one before another, or last. As it was if either is gone. */
export function move(q: QueueState, id: string, before: string | null): QueueState {
  const it = q.items.find((x) => x.id === id);
  const rest = without(q.items, id);
  const at = before === null ? rest.length : rest.findIndex((x) => x.id === before);
  return it && at >= 0 ? { ...q, items: rest.toSpliced(at, 0, it) } : q;
}

export const clear = (q: QueueState): QueueState => ({ ...q, items: [], earlier: [] });

export const replace = (q: QueueState, items: QueueItem[], earlier: QueueItem[]): QueueState =>
  ({ ...q, items: items.slice(0, QUEUE_MAX), earlier: newest(earlier) });

/**
 * `item` is on now. What was on goes to the earlier ones, once each. Going back
 * to an earlier one puts everything after it in the queue again.
 */
export function goTo(q: QueueState, item: QueueItem, how: From): QueueState {
  if (how.from === 'earlier') {
    const at = q.earlier.findIndex((x) => x.id === how.id);
    if (at >= 0) {
      const after = [...q.earlier.slice(at + 1), ...(q.now ? [q.now] : []), ...q.items];
      return { now: item, items: after.slice(0, QUEUE_MAX), earlier: q.earlier.slice(0, at) };
    }
  }
  // A film shared from a device can't be opened again.
  const was = q.now && q.now.key !== item.key && !q.now.key.startsWith('p2p:') ? [q.now] : [];
  const earlier = q.earlier.filter((x) => x.key !== item.key && x.key !== was[0]?.key);
  return {
    now: item,
    items: how.from === 'queue' ? without(q.items, how.id) : q.items,
    earlier: newest([...earlier, ...was]),
  };
}

export const withId = (item: Item, id: string, by?: string): QueueItem => ({ id, key: item.key, title: item.title, ...(by ? { by } : {}) });
