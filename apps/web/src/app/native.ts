import { browserNative, type Native, type NativeApp, openNative } from '@sang/bridge/web';
import { createStore } from '@sang/kit';

let now: Native = browserNative();
/** What this device can do for the page: a phone with the app, or a browser. Settled before the first screen. */
export const native = () => now;

/** How the page moves between its screens; the router's part of it. */
export interface Moves {
  open(path: string): void;
  back(): void;
  canGoBack(): boolean;
  /** After every move. */
  onMove(listener: () => void): void;
}

/** Once, before the first screen. In a browser it's done at once. */
export async function startNative(moves: Moves) {
  now = await openNative();
  if (!now.app) return;
  drawEdges(now);
  handleBack(now.app, moves);
  // A room link pressed in another app.
  now.app.onOpen(moves.open);
}

/** What is open over the screen, the newest last. */
const layers = createStore<readonly (() => void)[]>([]);
/** The phone's back button closes this first. Gives back how to take it off the list. Does nothing in a browser. */
export function closeOnBack(close: () => void): () => void {
  layers.update((all) => [...all, close]);
  return () => layers.update((all) => all.filter((one) => one !== close));
}

/** Android has to know beforehand whether back closes something here: if not, it shows the way out under the finger. */
function handleBack(app: NativeApp, moves: Moves) {
  const look = () => app.backAvailable(layers.get().length > 0 || moves.canGoBack());
  look();
  layers.subscribe(look);
  moves.onMove(look);
  app.onBack(() => {
    const close = layers.get().at(-1);
    if (close) close();
    else moves.back();
  });
}

/** The page is the whole window of the app, behind the clock and the buttons, so it has to know where they are. */
function drawEdges(phone: Native) {
  const page = document.documentElement;
  const edges = () => {
    const { top, right, bottom, left, keyboard } = phone.insets.get();
    // The keyboard covers the buttons at the bottom.
    const sides = { t: top, r: right, b: keyboard ? 0 : bottom, l: left };
    for (const [side, size] of Object.entries(sides)) page.style.setProperty(`--safe-${side}`, `${size}px`);
  };
  edges();
  phone.insets.subscribe(edges);

  // The clock and the battery are drawn on the page's own colour.
  const colours = () => {
    const style = getComputedStyle(page);
    phone.bars({ dark: style.colorScheme !== 'light', colour: style.getPropertyValue('--bg').trim() });
  };
  colours();
  new MutationObserver(colours).observe(page, { attributeFilter: ['data-theme'] });
}
