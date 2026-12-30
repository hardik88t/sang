/** Turned on its side, a phone shows nothing but Sang: no clock, no battery, no address. A browser lets a page ask for
    that at the very moment it is turned, and else only with a press. The Android app does it by itself. Who takes the
    bars back has them until the next turn. */
export function watchTurns() {
  const turning = screen.orientation as ScreenOrientation | undefined;
  const follow = () => {
    const lies = turning?.type.startsWith('landscape');
    if (lies === Boolean(document.fullscreenElement)) return;
    if (!matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) >= 600) return; // a phone only
    const full = lies ? document.documentElement.requestFullscreen?.() : document.exitFullscreen();
    // Once more: it may be turned back already. Where it isn't allowed, the bars stay.
    full?.then(follow, () => {});
  };
  turning?.addEventListener('change', follow);
}
