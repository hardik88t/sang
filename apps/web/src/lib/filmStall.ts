// When the room should hear that this player isn't ready, so everyone waits for it.
// A busy phone hiccups for a moment now and then with plenty loaded. Telling the
// room each time stops everyone, and the jump back into line that follows is one
// more hiccup: the room then stops again and again. So a film that has played and
// has more loaded gets a moment to recover first. One with nothing loaded says so at once.
export const HICCUP_MS = 1_000;
/** Sang's own small jump into line isn't loading, unless it never ends. */
export const OWN_JUMP_MS = 4_000;
/** Up to this far off (seconds) the player catches up by speed, without a jump. */
export const CATCH_UP_S = 2;

type Player = Pick<HTMLVideoElement, 'buffered' | 'currentTime' | 'readyState' | 'ended'>;

function moreLoaded(v: Player): boolean {
  for (let i = 0; i < v.buffered.length; i++) {
    if (v.buffered.start(i) <= v.currentTime && v.buffered.end(i) > v.currentTime + 0.5) return true;
  }
  return false;
}

/** How far off this player may be before it jumps to the room's second. */
export function jumpPast(st: { running?: boolean; playing?: boolean; hold?: unknown }): number {
  // Stopped only until someone has loaded: it carries on in a moment, so no jump.
  const waiting = Boolean(st.playing) && !st.running && !st.hold;
  return st.running || waiting ? CATCH_UP_S : 0.15;
}

export function createStallReporter(report: (loading: boolean) => void) {
  let started = false;
  let ownJump = false;
  let told = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stopTimer = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const tell = () => { told = true; report(true); };

  return {
    /** Another film is loading: nothing of the last one counts. */
    reset() {
      stopTimer();
      started = ownJump = told = false;
    },
    /** Sang is about to move the player a little, to match the room. */
    smallJump() { ownJump = true; },
    notReady(v: Player) {
      if (told) return;
      if (!started || !moreLoaded(v)) { stopTimer(); tell(); return; }
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        if (v.readyState < 3 && !v.ended) tell();
      }, ownJump ? OWN_JUMP_MS : HICCUP_MS);
    },
    ready() {
      stopTimer();
      started = true;
      ownJump = told = false;
      report(false);
    },
  };
}
