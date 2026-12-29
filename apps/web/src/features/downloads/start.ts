// What waits until the first page is up: keeping the app and the films on this device.
import { router } from '@/app/router.tsx';
import { say } from '@/ui';
import { deviceFilms } from './films.ts';
import { keepShell, newVersion } from './shell.ts';

/** Nobody wants to hear of a new version in the middle of a film. */
const isWatching = () => /^\/(r|watch)\//.test(router.state.location.pathname);

export function start() {
  void keepShell();
  deviceFilms.start();
  let told = false;
  const tell = () => {
    if (told || !newVersion.get() || isWatching()) return;
    told = true;
    say('A new version of Sang is ready', { action: { label: 'Reload', onClick: () => location.reload() } });
  };
  newVersion.subscribe(tell);
  router.subscribe('onResolved', tell);
  tell();
}
