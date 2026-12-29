import type { Timers } from '@sang/kit';
import type { RoomClient } from '@sang/room-client';
import type { PlaybackClient } from './client.ts';

/** Joins the playback client to a room. Call it before `room.join()`. Gives back how to part them. */
export function connectPlayback(room: RoomClient, client: PlaybackClient, timers: Timers): () => void {
  let stopTimer: (() => void) | null = null;
  function keepTime() {
    stopTimer?.();
    client.tick();
    stopTimer = timers.after(Math.min(1_000, Math.max(50, client.nextTick())), keepTime);
  }
  const status = () => {
    if (room.status.get().is !== 'here') return client.disconnected();
    client.connected();
    keepTime();
  };
  // The welcome comes first in its frame: the client knows it is connected before it hears what is on.
  const offs = [
    room.on('pb.film', client.receive),
    room.on('pb.state', client.receive),
    room.on('q.state', client.receive),
    room.on('pb.ack', client.receive),
    room.on('pb.peer', client.receive),
    room.on('pb.time', client.receive),
    room.status.subscribe(status),
  ];
  keepTime();
  return () => {
    for (const off of offs) off();
    stopTimer?.();
    client.disconnected();
  };
}
