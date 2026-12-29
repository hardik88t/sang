/** Runs once the page has nothing better to do. The answer calls it off. */
export function whenQuiet(run: () => void): () => void {
  if ('requestIdleCallback' in window) {
    const id = requestIdleCallback(run, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }
  // Safari has no such call: after the next picture is drawn is close enough.
  const id = requestAnimationFrame(() => setTimeout(run, 0));
  return () => cancelAnimationFrame(id);
}
