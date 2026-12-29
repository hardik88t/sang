import { browserNative, type Native, openNative } from '@sang/bridge/web';

let now: Native = browserNative();
/** What this device can do for the page: a phone with the app, or a browser. Settled before the first screen. */
export const native = () => now;

/** Once, before the first screen. In a browser it's done at once. `open` goes to a screen of ours. */
export async function startNative(open: (path: string) => void) {
  now = await openNative();
  if (!now.app) return;
  drawEdges(now);
  // A room link pressed in another app.
  now.app.onOpen(open);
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
