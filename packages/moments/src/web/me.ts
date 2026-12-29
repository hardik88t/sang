import type { Who } from '@sang/protocol/room';
import type { RoomClient } from '@sang/room-client';

/** This person among those in the room; null before the first welcome. */
export function meIn(room: RoomClient): Who | null {
  const id = room.me.get();
  const me = room.people.get().find((p) => p.id === id);
  return me ? { account: me.account, name: me.name } : null;
}
