// How the film goes on each device in the room, as they said. What this one says of itself comes with the first film:
// a room that opens has enough to load.
import { createStore, type Readable } from '@sang/kit';
import type { Doing } from '@sang/protocol';
import type { RoomClient } from '@sang/room-client';
import type { Playback } from '../playback/playback.ts';
import { reasonsOf } from './people.ts';

export type Doings = Readonly<Record<string, Doing>>;

export function shareDoing(room: RoomClient, { player, reasons }: Playback): { all: Readable<Doings>; stop(): void } {
  const all = createStore<Doings>({});
  let over = false;
  let asked = false;
  let quiet = () => {};
  const start = () => {
    if (over || asked || !player.room.get().film) return;
    asked = true;
    void import('./tellDoing.ts').then(
      ({ tellDoing }) => {
        if (!over) quiet = tellDoing(room, player);
      },
      () => {
        asked = false; // the next thing that happens in the room tries again
      },
    );
  };
  const offs = [
    player.room.subscribe(start),
    room.on('pb.doing', ({ of }) => {
      all.set(of);
      reasons.set(reasonsOf(of));
    }),
  ];
  return {
    all,
    stop() {
      over = true;
      quiet();
      for (const off of offs) off();
    },
  };
}
