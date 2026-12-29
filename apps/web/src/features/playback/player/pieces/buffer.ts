// One of a player's buffers. It takes one change at a time, and only so much: when it's full, what was shown already
// makes room, and if that isn't enough it waits until more was.

/** Seconds kept behind the player when it's full. */
const BEHIND = 3;

export interface Buffer {
  /** Empties it. What comes next is shown this much later than its pieces say. */
  clear(offset: number): Promise<void>;
  add(piece: BufferSource): Promise<void>;
  /** Lets go of everything before that second. */
  forget(before: number): Promise<void>;
  has(at: number, more: number): boolean;
  /** The first second that's still there. */
  first(): number;
}

/** `over`: this run has ended, so nothing of it may go in any more. `later`: wait a moment, the player moves on. */
export function createBuffer(sb: SourceBuffer, el: HTMLMediaElement, later: () => Promise<void>) {
  const settled = () =>
    new Promise<void>((resolve, reject) => {
      if (!sb.updating) {
        resolve();
        return;
      }
      const off = () => {
        sb.removeEventListener('updateend', done);
        sb.removeEventListener('error', bad);
      };
      const done = () => {
        off();
        resolve();
      };
      const bad = () => {
        off();
        reject(new Error('The browser refused a piece of the film'));
      };
      sb.addEventListener('updateend', done);
      sb.addEventListener('error', bad);
    });

  let queue: Promise<unknown> = Promise.resolve();
  function change(over: () => boolean, ...steps: (() => void)[]): Promise<void> {
    const mine = queue.then(async () => {
      for (const step of steps) {
        await settled();
        if (over()) return;
        step();
      }
      await settled();
    });
    queue = mine.catch(() => {});
    return mine;
  }

  return (over: () => boolean): Buffer => {
    const forget = (before: number) =>
      before > 0 && sb.buffered.length && sb.buffered.start(0) < before
        ? change(over, () => sb.remove(0, before))
        : Promise.resolve();
    return {
      forget,
      clear: (offset) =>
        change(
          over,
          // First, because it opens a film again that had come to its end: `abort` refuses one that has.
          () => sb.remove(0, Number.POSITIVE_INFINITY),
          () => sb.abort(),
          () => {
            sb.timestampOffset = offset;
          },
        ),
      async add(piece) {
        while (!over()) {
          try {
            await change(over, () => sb.appendBuffer(piece));
            return;
          } catch (error) {
            if ((error as Error)?.name !== 'QuotaExceededError') throw error;
            await forget(el.currentTime - BEHIND);
            await later();
          }
        }
      },
      first: () => (sb.buffered.length ? sb.buffered.start(0) : 0),
      has(at, more) {
        for (let i = 0; i < sb.buffered.length; i++)
          if (at >= sb.buffered.start(i) - 0.1 && at < sb.buffered.end(i) - more) return true;
        return false;
      },
    };
  };
}
