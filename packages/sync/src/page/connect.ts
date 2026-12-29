import type { Timers } from '@sang/kit';
import { HOLD_MS, type Person, SILENT_MS } from '@sang/protocol';
import type { RoomClient } from '@sang/room-client';
import type { PlaybackClient } from './client.ts';

/**
 * A room pauses for someone who is gone this long. It may hear of it later than the page does, so the page counts
 * from the latest it can: a few seconds seen twice are better than a few missed.
 */
const PAUSED_BY_THEN_MS = SILENT_MS + HOLD_MS;

/** Me, if the room pauses when I stay away: others watch, and no other device of mine is among them. */
function whoIsMissed(people: readonly Person[], id: string | null): Person | null {
  const me = people.find((p) => p.id === id);
  const others = people.filter((p) => p.id !== id && !p.away && !p.companion);
  return me && !me.companion && others.length > 0 && others.every((p) => p.account !== me.account) ? me : null;
}

/** Joins the playback client to a room. Call it before `room.join()`. Gives back how to part them. */
export function connectPlayback(room: RoomClient, client: PlaybackClient, timers: Timers): () => void {
  let stopTimer: (() => void) | null = null;
  let lostAt: number | null = null;
  function keepTime() {
    stopTimer?.();
    client.tick();
    const ago = lostAt === null ? -1 : timers.now() - lostAt - PAUSED_BY_THEN_MS;
    if (ago >= 0) {
      lostAt = null; // once: from here on it's as they like
      const me = whoIsMissed(room.people.get(), room.me.get());
      if (me) client.waitedFor(me.name, ago);
    }
    stopTimer = timers.after(Math.min(1_000, Math.max(50, client.nextTick())), keepTime);
  }
  const status = () => {
    const { is } = room.status.get();
    if (is !== 'here') {
      if (is === 'lost' && client.online()) lostAt = timers.now();
      return client.disconnected();
    }
    lostAt = null;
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
