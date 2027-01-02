import { createStore } from '@sang/kit';

/** Chrome's and Edge's own question. Other browsers have none, and there the offer never shows. */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}

/** Not null while this browser can install Sang. */
export const installable = createStore<InstallEvent | null>(null);

/** From the start: the browser says it once, right after the page has loaded. */
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // no bar of the browser's: the offer is on the You page
    installable.set(event as InstallEvent);
  });
  window.addEventListener('appinstalled', () => installable.set(null));
}
