// How far this person got: kept every few seconds while the film plays, when it
// stops, and when the page goes away.
import type { Ms, Secs } from '@sang/sync';

const EVERY_MS = 10_000;
/** The first seconds of a film are only a look at it. */
const FROM_S = 5;

export interface Place { key: string; pos: Secs; length: Secs }

export function createProgress(save: (place: Place, leaving: boolean) => void, local: () => Ms) {
  let last: Place | null = null;           // the latest that's known
  let saved: Place | null = null;
  let savedAt = -Infinity;
  let going = false;

  function flush(leaving = false) {
    if (!last || last.pos < FROM_S || (saved?.key === last.key && Math.abs(saved.pos - last.pos) < 1)) return;
    saved = last;
    savedAt = local();
    save(last, leaving);
  }
  return {
    /** Call now and then. null: nothing is on whose place is worth keeping. */
    look(place: Place | null, playing: boolean) {
      if (last && last.key !== place?.key) { flush(); last = saved = null; }
      last = place;
      const stopped = going && !playing;
      going = playing;
      if (stopped || (playing && local() - savedAt >= EVERY_MS)) flush();
    },
    /** The page is going away. */
    leave: () => flush(true),
  };
}
