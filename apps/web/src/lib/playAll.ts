// Play all: the first video opens in a room the usual way, and the rest waits
// here until that room is open, then becomes its queue in one message.
export interface PlayAllItem {
  path: string;
  title: string;
}

let waiting: { first: string; name: string; rest: PlayAllItem[] } | null = null;

export function playAllAfter(first: string, name: string, rest: PlayAllItem[]) {
  waiting = rest.length ? { first, name, rest } : null;
}

export const queueMessage = (name: string, items: PlayAllItem[]) => ({
  type: 'queue-list',
  name,
  items: items.slice(0, 50).map((x) => ({ title: x.title, ...(x.path.startsWith('url:') ? { url: x.path.slice(4) } : { movie: x.path }) })),
});

/** The message for the rest of the playlist `path` was started from, once: it's the room's queue from then on. */
export function takePlayAll(path: string) {
  const w = waiting;
  waiting = null;
  return w && w.first === path ? { ...queueMessage(w.name, w.rest), replace: true } : null;
}

export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
