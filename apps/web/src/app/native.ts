import { browserNative, type Native } from '@sang/bridge/web';

let now: Native = browserNative();
/** What this device can do for the page: a phone with the app, or a browser. Settled before the first screen. */
export const native = () => now;
/** For the part that asks the app (startNative.ts). */
export const isNative = (phone: Native) => {
  now = phone;
};
