import { userEvents } from './events.ts';
import { currentRoom } from './room.ts';

/** Tells the connections when the page goes out of sight or the network may be back, instead of each of them watching. */
export function watchPage() {
  const look = () => {
    currentRoom.get()?.client.poke();
    userEvents.poke();
  };
  window.addEventListener('online', look);
  // Back from the browser's page cache: every connection was cut.
  window.addEventListener('pageshow', (event) => event.persisted && look());
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    const room = currentRoom.get();
    room?.client.setHidden(hidden);
    room?.call.shown(!hidden);
    if (!hidden) userEvents.poke();
  });
}
