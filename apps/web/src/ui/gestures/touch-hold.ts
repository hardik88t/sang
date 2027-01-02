// Holding a finger on something in Sang never opens the browser's own popup
// ("Open link", "Download video", "Share image"…): on the film a hold means 2×,
// and elsewhere it means nothing. A right-click with a mouse still opens the
// menu, and Sang's own holds (the reactions bar) still get their event.
//
// Nor is anything dragged off like a web page's link or picture, by a finger or a mouse: what moves in
// Sang is moved by Sang itself. Words that were selected may still be.
//
// The popup stays where it's useful: chat text and typing boxes (copy, paste),
// and links that leave Sang.
export const HOLD_MENU_OK = [
  'textarea',
  '[contenteditable]:not([contenteditable="false"])',
  'input:not([type])',
  ...['text', 'search', 'url', 'email', 'password', 'number', 'tel'].map((t) => `input[type="${t}"]`),
  'a[target="_blank"]',
  '[data-hold-menu]',
].join(', ');

// How long after a finger last came down a menu with no pointer type counts as its.
const TOUCH_MS = 3000;

type MenuEvent = { pointerType?: string; target: unknown };

// Was this menu opened by a finger or pen? Chrome says so on the event itself;
// where a browser doesn't, go by the last thing that touched the page.
export function fromTouch(e: MenuEvent, lastTouchAt: number, now = Date.now()): boolean {
  if (e.pointerType) return e.pointerType !== 'mouse';
  return lastTouchAt > 0 && now - lastTouchAt < TOUCH_MS;
}

export function blocksHoldMenu(e: MenuEvent, lastTouchAt: number, now = Date.now()): boolean {
  if (!fromTouch(e, lastTouchAt, now)) return false;
  const el = e.target as {
    closest?: (sel: string) => unknown;
    parentElement?: { closest: (sel: string) => unknown } | null;
  } | null;
  const find = el?.closest ? el : el?.parentElement; // a text node has no closest()
  return !find?.closest?.(HOLD_MENU_OK);
}

// For the whole app, once. In the capture phase, so nothing that stops the
// event on its way can let the popup through.
export function installTouchHold(doc: Document = document): () => void {
  let lastTouchAt = 0;
  const onDown = (e: PointerEvent) => {
    lastTouchAt = e.pointerType === 'mouse' ? 0 : Date.now();
  };
  const onMenu = (e: MouseEvent) => {
    if (blocksHoldMenu(e as MouseEvent & { pointerType?: string }, lastTouchAt)) e.preventDefault();
  };
  const onDrag = (e: DragEvent) => {
    if (e.target instanceof Element && !e.target.closest('a[target="_blank"]')) e.preventDefault();
  };
  doc.addEventListener('pointerdown', onDown, { capture: true });
  doc.addEventListener('contextmenu', onMenu, { capture: true });
  doc.addEventListener('dragstart', onDrag, { capture: true });
  return () => {
    doc.removeEventListener('pointerdown', onDown, { capture: true });
    doc.removeEventListener('contextmenu', onMenu, { capture: true });
    doc.removeEventListener('dragstart', onDrag, { capture: true });
  };
}
