const waiting = new Set<() => void>();
let up = false;

/** The app says it once, when the first page is there to be used. Until then, nothing else is fetched beside it. */
export function pageIsUp(): void {
  if (up) return;
  up = true;
  performance.mark('up'); // e2e/measure/load.ts counts what was asked for before it
  // Its pictures are only being asked for now, and they come first.
  setTimeout(() => {
    for (const run of waiting) idle(run);
    waiting.clear();
  }, PICTURES);
}
const PICTURES = 500;

function idle(run: () => void) {
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 });
  // Safari has no such call: after the next picture is drawn is close enough.
  else requestAnimationFrame(() => setTimeout(run, 0));
}

/** Runs once the page is up and has nothing better to do. The answer calls it off. */
export function whenQuiet(run: () => void): () => void {
  let off = false;
  const mine = () => {
    if (!off) run();
  };
  if (up) idle(mine);
  else waiting.add(mine);
  return () => {
    off = true;
    waiting.delete(mine);
  };
}

const coming = new Set<object>();
let noneComing = () => {};
let gap = Promise.resolve();

/** Someone waits for this, so what can come later isn't fetched beside it. Call the answer once it's there. */
export function comesFirst(): () => void {
  const it = {};
  if (coming.size === 0)
    gap = new Promise((done) => {
      noneComing = done;
    });
  coming.add(it);
  return () => {
    if (coming.delete(it) && coming.size === 0) noneComing();
  };
}
/** Resolves when nobody waits for anything of that kind. */
export async function nothingFirst(): Promise<void> {
  while (coming.size > 0) await gap;
}
