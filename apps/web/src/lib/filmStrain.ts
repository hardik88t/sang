// Is this device too busy to show the film? Fed the player's frame counts once a
// second; true when over a fifth of the frames were dropped twice in a row.
const WINDOW_FRAMES = 100;
const TOO_MANY = 0.2;

export function createStrainWatch() {
  let from: { dropped: number; total: number } | null = null;
  let bad = 0;
  return {
    reset() { from = null; bad = 0; },
    sample(dropped: number, total: number): boolean {
      if (!from || total < from.total || dropped < from.dropped) {
        from = { dropped, total };
        bad = 0;
        return false;
      }
      const frames = total - from.total;
      if (frames < WINDOW_FRAMES) return false;
      bad = (dropped - from.dropped) / frames > TOO_MANY ? bad + 1 : 0;
      from = { dropped, total };
      if (bad < 2) return false;
      bad = 0;
      return true;
    },
  };
}
