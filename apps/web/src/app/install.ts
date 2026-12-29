import { createStore, type Readable } from '@sang/kit';

/** Chrome's and Edge's own question. Other browsers have none, and there the offer never shows. */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}

const asked = createStore<InstallEvent | null>(null);
/** Not null while this browser can install Sang. */
export const installable: Readable<Event | null> = asked;

/** From the start: the browser says it once, right after the page has loaded. */
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // no bar of the browser's: the offer is on the You page
    asked.set(event as InstallEvent);
  });
  window.addEventListener('appinstalled', () => asked.set(null));
}

export function install() {
  const event = asked.get();
  asked.set(null); // it can be used once; the browser sends a new one after a no
  void event?.prompt();
}
