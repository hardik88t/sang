// The room's queue: one list in one order, and which of it is on. What lies before that was on or was passed by, what
// lies after it still waits. Picking one changes only which one is on.
// Videos are named by id, never by place, so two people changing it at once each change what they meant to.
import { QUEUE_MAX, type QueueItem, type QueueState, SHARED } from '@sang/protocol';

export const emptyQueue = (): QueueState => ({ now: null, items: [], earlier: [] });

/** A playlist around the film that is on: what comes after it, and what came before. */
export interface Around {
  items: QueueItem[];
  earlier: QueueItem[];
  name?: string | undefined;
}

type Places = Pick<QueueState, 'earlier' | 'now' | 'items'>;
/** All of it. null is the place of what is on while nothing is. */
const whole = ({ earlier, now, items }: QueueState) => [...earlier, now, ...items];
const real = (list: (QueueItem | null)[]) => list.filter((x) => x !== null);
const cut = (list: (QueueItem | null)[], at: number): Places => ({
  earlier: real(list.slice(0, at)),
  now: list[at] ?? null,
  items: real(list.slice(at + 1)),
});
const without = (list: QueueItem[], id: string) => list.filter((x) => x.id !== id);
/** A film shared from a device can't be opened again, so it doesn't stay. */
const stays = (x: QueueItem | null) => x !== null && !x.key.startsWith(SHARED);

/** Beside what waits and what is on, there is room for this many. */
const left = ({ now, items }: QueueState) => Math.max(0, QUEUE_MAX - items.length - (now ? 1 : 0));
/** Full, it lets go of what was on first. */
const held = (q: QueueState): QueueState =>
  q.earlier.length > left(q) ? { ...q, earlier: q.earlier.slice(q.earlier.length - left(q)) } : q;

/** How many of `n` more there is room for. */
export const fits = (q: QueueState, n: number) => Math.min(n, left(q));

export const add = (q: QueueState, items: QueueItem[], first = false): QueueState => {
  const more = items.slice(0, fits(q, items.length));
  return held({ ...q, items: first ? [...more, ...q.items] : [...q.items, ...more] });
};

export const remove = (q: QueueState, id: string): QueueState => ({
  ...q,
  items: without(q.items, id),
  earlier: without(q.earlier, id),
});

/** Puts one before another, or last. As it was if either is gone. */
export function move(q: QueueState, id: string, before: string | null): QueueState {
  const list = whole(q);
  const from = list.findIndex((x) => x?.id === id);
  const item = list[from];
  if (!item) return q;
  const rest = list.toSpliced(from, 1);
  const at = before === null ? rest.length : rest.findIndex((x) => x?.id === before);
  if (at < 0) return q;
  const next = rest.toSpliced(at, 0, item);
  return { ...q, ...cut(next, next.indexOf(q.now)) };
}

export const clear = ({ now }: QueueState): QueueState => ({ ...emptyQueue(), now });

/** This one of the list is on now. null: it isn't in it any more. */
export function goTo(q: QueueState, id: string): QueueState | null {
  const list = whole(q).filter((x) => stays(x) || x?.id === id);
  const at = list.findIndex((x) => x?.id === id);
  return at < 0 ? null : { ...q, ...cut(list, at) };
}

/** Something from outside the list comes on between what was on and what comes next. */
export const between = (q: QueueState, item: QueueItem): QueueState =>
  held({ ...q, earlier: [...q.earlier, q.now].filter(stays) as QueueItem[], now: item });

/** The rest of its playlist around what is on. What was added in the meantime comes after. */
export const around = (q: QueueState, { items, earlier, name }: Around): QueueState =>
  held({
    now: q.now,
    earlier: [...q.earlier, ...earlier],
    items: [...items, ...q.items].slice(0, QUEUE_MAX - 1),
    ...(name ? { name } : {}),
  });

/** A new list takes the place of the old one. `since`: what was added after they asked for it stays. */
export const startOver = (q: QueueState, now: QueueItem, list: Around, since: number): QueueState =>
  around({ now, earlier: [], items: q.items.filter(({ id }) => Number(id.slice(1)) > since) }, list);
