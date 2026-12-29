import { connect, type Port } from '../client.ts';
import { browserNative } from './browser.ts';
import { appNative, type Native } from './native.ts';

export { browserNative } from './browser.ts';
export type * from './native.ts';

declare global {
  interface Window {
    /** Put there by the Android app, for our own address only. */
    sangNative?: Port;
  }
}

/** Once, before the first screen. If the app doesn't answer, the page works as in a browser. */
export async function openNative(): Promise<Native> {
  const port = window.sangNative;
  if (!port) return browserNative();
  try {
    return await appNative(connect(port));
  } catch (error) {
    console.error('The app does not answer', error);
    return browserNative();
  }
}
