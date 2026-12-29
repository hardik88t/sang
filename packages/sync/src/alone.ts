// Watching alone: the room's own rules, run inside the page. The player, the
// queue and the buttons work the same as in a room, and moving on to a room
// takes along what's on and what comes next.
import type { Film, Item, Ms, ToRoom, ToDevice, QueueCommand } from './types';
import { createPlayback, type SavedPlayback } from './playback';

export interface AloneHooks {
  /** To the client in this page. */
  receive(msg: ToDevice): void;
  open(item: Item): Promise<Film>;
  /** Keep this for the next visit. */
  save?(state: SavedPlayback): void;
  now(): Ms;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
}

const ME = 'me';

export function createAlone(hooks: AloneHooks, saved: SavedPlayback | null = null) {
  const room = createPlayback(saved);
  let timer: unknown = null;
  let stopped = false;

  /** As it is now, standing still: while nobody is here the film doesn't move. */
  function snapshot(): SavedPlayback {
    const now = hooks.now();
    const s = room.saved();
    return { ...s, line: { ...s.line, pos: room.position(now), at: now, running: false }, seats: [] };
  }

  function run(effects: ReturnType<typeof room.wake>) {
    if (stopped) return;
    for (const e of effects) {
      if (e.do === 'send') hooks.receive(e.msg);
      else if (e.do === 'save') hooks.save?.(snapshot());
      else if (e.do === 'open') {
        hooks.open(e.item).then(
          (film) => run(room.opened(e.id, film, hooks.now())),
          (err: unknown) => {
            const why = err instanceof Error ? err.message : String(err);
            run(room.openFailed(e.id, why, hooks.now()));
          },
        );
      }
    }
    if (timer !== null) hooks.clearTimer(timer);
    const at = room.nextWake(hooks.now());
    timer = at === null ? null : hooks.setTimer(() => run(room.wake(hooks.now())), Math.max(0, at - hooks.now()));
  }

  return {
    start() {
      run(room.join({ id: ME, name: '', person: ME, plays: true }, hooks.now()));
      for (const msg of room.hello(hooks.now())) hooks.receive(msg);
    },
    /** What the client sends goes here instead of to a server. The answer comes after, as it would from one. */
    send(msg: ToRoom): boolean {
      if (stopped) return false;
      queueMicrotask(() => run(room.message(ME, msg, hooks.now())));
      return true;
    },
    room,
    /** Saved after every change; call this now and then too, and when the page goes away, so the place is right. */
    snapshot,
    /** What to ask a room for, to carry on there. null: nothing is on. */
    takeAlong(): QueueCommand | null {
      const film = room.film();
      if (!film || film.host) return null;
      const { items, earlier } = room.queue();
      const bare = ({ key, title }: Item): Item => ({ key, title });
      return {
        do: 'put', item: bare(film), pos: room.position(hooks.now()), play: room.view(hooks.now()).playing,
        ...(items.length || earlier.length ? { queue: { items: items.map(bare), earlier: earlier.map(bare) } } : {}),
      };
    },
    stop() {
      stopped = true;
      if (timer !== null) hooks.clearTimer(timer);
    },
  };
}
export type Alone = ReturnType<typeof createAlone>;

// Every place this runs in has it; the package itself is built without a page's or a server's types.
declare const queueMicrotask: (fn: () => void) => void;
