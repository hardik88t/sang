// What waits until the first page is up: keeping the app and the films on this device, and your emojis on all of yours.

import { t } from '@sang/words';
import { currentAlone, currentRoom } from '@/app/room.ts';
import { router } from '@/app/router.tsx';
import { watchTurns } from '@/app/turned.ts';
import { say } from '@/ui';
import { sending } from '../library/sounds.ts';
import { syncEmojis } from '../reactions/sync.ts';
import { comingHere } from './coming.ts';
import { filmsHere } from './device.ts';
import { deviceFilms } from './films.ts';
import { type Here, hereOf, isComing } from './here.ts';
import { watchSpace } from './lowSpace.ts';
import { keepForFilms, keepShell, newVersion } from './shell.ts';
import { isOpened, type KnownFilm } from './wire.ts';

/** Nobody wants to hear of a new version, or of another film, in the middle of one. */
const isWatching = () => /^\/(r|watch)\//.test(router.state.location.pathname);

/**
 * On the way to another page the newer Sang can come without anyone noticing: into a room above all, where nobody is told
 * of it and an old page could stay for hours. Not while a film, a room or something being sent would be lost.
 */
function moveOn(href: string) {
  if (!newVersion.get() || currentRoom.get() || currentAlone.get() || sending.get().length) return;
  const to = new URL(href, location.origin).href;
  if (to === location.href) location.reload();
  else location.assign(to);
}

export function start() {
  void keepShell();
  if (!window.sangNative) watchTurns();
  syncEmojis();
  deviceFilms.start();
  let told = false;
  const tell = () => {
    if (told || !newVersion.get() || isWatching()) return;
    told = true;
    say(t('A new version of Sang is ready'), { action: { label: t('Reload'), onClick: () => location.reload() } });
  };
  newVersion.subscribe(tell);
  router.subscribe('onBeforeNavigate', ({ pathChanged, toLocation }) => pathChanged && moveOn(toLocation.href));
  router.subscribe('onResolved', tell);
  tell();
  tellOfDownloads();
  bringWhatPlaysThem();
  watchSpace();
}

/** Without a connection, a film that this browser can't play by itself needs what plays it here too. */
function bringWhatPlaysThem() {
  let has = false;
  const look = () => {
    if (has || !filmsHere.get()?.some(({ state, kept, film }) => state === 'done' && (kept || mayNeedIt(film)))) return;
    has = true;
    void keepForFilms();
  };
  filmsHere.subscribe(look);
  look();
}
const mayNeedIt = (film: KnownFilm | null) => isOpened(film) && film.ready === 'check';

/** The Downloads page shows how each of them goes. */
const isListed = () => router.state.location.pathname === '/you/downloads';
/** A download ends long after someone asked for it, and on another page. */
function tellOfDownloads() {
  let before: ReadonlyMap<string, Here> | null = null;
  const count = () => {
    const theirs = deviceFilms.mine(filmsHere.get());
    comingHere.set(theirs.filter((film) => isComing(hereOf(film))).length);
  };
  // Another person may have signed in.
  router.subscribe('onResolved', count);
  filmsHere.subscribe(() => {
    count();
    const films = filmsHere.get();
    if (!films) return;
    const isSeen = document.visibilityState === 'visible' && !isWatching() && !isListed();
    for (const film of before && isSeen ? deviceFilms.mine(films) : []) {
      // A short one is here before anyone heard that it was coming.
      const [was = 'waiting', is] = [before?.get(film.key), hereOf(film)];
      if (!isComing(was) || !film.film) continue;
      const { title } = film.film;
      if (is === 'kept') say(t('“{title}” is on this device now', { title }));
      if (is === 'failed') say(t('“{title}” stopped downloading', { title }), { bad: true, action: see() });
    }
    before = new Map(films.map((film) => [film.key, hereOf(film)]));
  });
}
const see = () => ({ label: t('See why'), onClick: () => void router.navigate({ to: '/you/downloads' }) });
