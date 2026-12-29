/** Called as a finger comes down: the click its touch ends in goes nowhere. A browser gives that click to whatever is under
    the finger by then, which can be a button that only came because of the touch. */
export function noClick() {
  const over = new AbortController();
  const how = { capture: true, signal: over.signal };
  const drop = (e: MouseEvent) => {
    over.abort();
    if (!e.detail) return; // a key's
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('click', drop, how);
  window.addEventListener('pointerdown', () => over.abort(), how);
}
