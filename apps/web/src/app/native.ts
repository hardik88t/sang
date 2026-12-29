import { browserNative, type Native } from '@sang/bridge/web';

const now: Native = browserNative();
/** What this device can do for the page: a phone with the app, or a browser. Settled before the first screen. */
export const native = () => now;
