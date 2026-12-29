import { RoomClient } from '@sang/room-client';
import { deviceName } from '@/app/device.ts';
import { socketTo } from '@/app/events.ts';
import { currentRoom, type RoomSession, setRoom } from '@/app/room.ts';

const memory = (id: string) => ({
  get: () => sessionStorage.getItem(`room:${id}`),
  set: (resume: string | null) =>
    resume === null ? sessionStorage.removeItem(`room:${id}`) : sessionStorage.setItem(`room:${id}`, resume),
});

/** Goes into a room, leaving the one before. In that room already: nothing happens. */
export function enterRoom(id: string): RoomSession {
  const now = currentRoom.get();
  if (now?.id === id) return now;
  const client = new RoomClient({
    connect: socketTo(`/ws/rooms/${encodeURIComponent(id)}`),
    device: deviceName(),
    memory: memory(id),
  });
  // Each feature makes its own side of the room here, before `join`: a room says everything once.
  const session: RoomSession = { id, client, end: () => client.leave() };
  setRoom(session);
  client.join();
  return session;
}
