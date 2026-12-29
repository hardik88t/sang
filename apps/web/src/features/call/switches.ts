import type { Switches } from '@sang/call/web';

// How they last left their mic and camera on this device: that's how they join.
const LAST = 'sang-call';

/** The first time, the mic is on and the camera off. */
export function lastSwitches(): Switches {
  try {
    const was = JSON.parse(localStorage.getItem(LAST) ?? '{}');
    return { mic: was.mic !== false, cam: was.cam === true };
  } catch {
    return { mic: true, cam: false };
  }
}

export function remember(left: Switches) {
  try {
    localStorage.setItem(LAST, JSON.stringify(left));
  } catch {
    // private mode: as the first time
  }
}
