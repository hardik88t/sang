// How the film goes on each device in the room, as they said. What this one says of itself comes with the first film:
// a room that opens has enough to load.
import { createStore, type Readable } from '@sang/kit';
import type { Doings } from '@sang/protocol';
import type { RoomClient } from '@sang/room-client';
import type { Playback } from '../playback/playback.ts';

export function shareDoing(room: RoomClient, playback: Playback): { all: Readable<Doings>; stop(): void } {
  const all = createStore<Doings>({});
  let over = false;
  let asked = false;
  let quiet = () => {};
  const start = () => {
    if (over || asked || !playback.player.room.get().film) return;
    asked = true;
    void import('./tellDoing.ts').then(
      ({ tellDoing }) => {
        if (!over) quiet = tellDoing(room, playback, all);
      },
      () => {
        asked = false; // the next thing that happens in the room tries again
      },
    );
  };
  const offs = [playback.player.room.subscribe(start), room.on('doing.all', ({ of }) => all.set(of))];
  return {
    all,
    stop() {
      over = true;
      quiet();
      for (const off of offs) off();
    },
  };
}
