import { type Native, openNative } from '@sang/bridge/web';
import { whenQuiet } from '@/ui';
import { isNative } from './native.ts';

/** Once, before the first screen, and only in the app. */
export async function startNative(history: { push(path: string): void }) {
  const phone = await openNative();
  isNative(phone);
  if (!phone.app) return;
  phone.app.language(document.documentElement.lang);
  drawEdges(phone);
  // A room link pressed in another app.
  phone.app.onOpen((path) => history.push(path));
  whenQuiet(async () => (await import('@/features/phone/update.ts')).tellAboutUpdates(phone));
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
