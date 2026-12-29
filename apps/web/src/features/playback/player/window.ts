/** Hidden for this long: the device may have slept, and its clock with it. */
const SLEPT_MS = 30_000;

/** Tells the player what happens to the page around it. `signal` ends it. */
export function watchWindow(tell: { touched(): void; woke(): void; seen(): void }, signal: AbortSignal) {
  // A browser that kept the film silent, or still, lets it go with the first touch.
  for (const type of ['pointerup', 'mousedown', 'keydown'])
    window.addEventListener(type, tell.touched, { capture: true, passive: true, signal });
  let hiddenAt = 0;
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (Date.now() - hiddenAt > SLEPT_MS) tell.woke();
      tell.seen();
    },
    { signal },
  );
}
