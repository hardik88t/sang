// Someone signs in or out. Whatever a page knows is for the person who was here until then: in this tab, in the others,
// which have the same cookie, and also when it was done on another device or by the admin.
import { writeKept } from '@/features/alone/kept.ts';
import { ANSWERS } from '@/sw/names.ts';
import { userEvents } from './events.ts';
import { meQuery, queryClient } from './queries.ts';
import { leaveRoom, stopAlone } from './room.ts';

/** The `mutationKey` of whatever ends this page's own session: it still has things to do before the page forgets. */
export const LEAVING = ['leaving'];

let others: BroadcastChannel | null = null;

/** Someone signed in or out here: nothing the page knew, and no room or film, belongs to them. */
export function forgetEverything() {
  void forget();
  others?.postMessage('changed');
}

async function forget() {
  leaveRoom();
  stopAlone();
  // Also of a page that was loaded again and plays nothing now.
  writeKept(null);
  queryClient.clear();
  // What the service worker kept to show without a connection.
  if ('caches' in globalThis) await caches.delete(ANSWERS).catch(() => {});
}

/** It happened somewhere else: the page begins anew, for whoever is here now. */
async function startOver() {
  if (!queryClient.getQueryData(meQuery.queryKey)?.viewer || queryClient.isMutating({ mutationKey: LEAVING })) return;
  await forget();
  location.reload();
}

export function watchOtherTabs() {
  if (!('BroadcastChannel' in window)) return;
  others = new BroadcastChannel('sang:who');
  others.onmessage = () => void startOver();
}
/** While a page is open that listens to the server. The answer stops it. */
export const watchSession = () =>
  userEvents.listen((event) => {
    if (event.t === 'signedOut') void startOver();
    // features/reactions/sync.ts has them from there.
    if (event.t === 'emojis.changed') void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
  });
