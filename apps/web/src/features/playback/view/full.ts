import type { Native } from '@sang/bridge/web';
import { filled, layoutNow } from '@/screens/room/layout.ts';

/** Only the film, on the whole screen. `turn`: how a phone is held for it. Must begin with a press. */
export async function setFull(native: Native, on: boolean, turn: 'landscape' | 'portrait' = 'landscape') {
  filled.set(on);
  try {
    // In the app a phone on its side keeps the whole glass for the film anyway.
    await native.fullscreen(on || (native.app !== null && layoutNow() === 'side'));
  } catch {
    // The browser won't: the film fills the page instead.
  }
  if (!on) await native.orientation('any');
  else if (matchMedia('(pointer: coarse)').matches) await native.orientation(turn);
}
