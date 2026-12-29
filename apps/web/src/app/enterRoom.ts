import { ChatClient, ReactionsClient } from '@sang/moments/web';
import { RoomClient } from '@sang/room-client';
import { openCall } from '@/features/call/open.ts';
import { companionMemory, openCompanion } from '@/features/companion/companion.ts';
import { deviceName } from './device.ts';
import { socketTo } from './events.ts';
import { currentRoom, type RoomSession } from './room.ts';

const memory = (id: string) => ({
  get: () => sessionStorage.getItem(`room:${id}`),
  set: (resume: string | null) =>
    resume === null ? sessionStorage.removeItem(`room:${id}`) : sessionStorage.setItem(`room:${id}`, resume),
});

/** Goes into a room, leaving the one before. In that room already: nothing happens. */
export function enterRoom(id: string): RoomSession {
  const now = currentRoom.get();
  if (now?.id === id && now.client.status.get().is !== 'ended') return now;
  now?.client.leave();
  const client = new RoomClient({
    connect: socketTo(`/ws/rooms/${encodeURIComponent(id)}`),
    device: deviceName(),
    memory: memory(id),
  });
  // Every feature's side of the room is made before `join`: a room says everything once, right after the welcome.
  const session: RoomSession = {
    id,
    client,
    call: openCall(client),
    chat: new ChatClient(client),
    reactions: new ReactionsClient(client),
    companion: openCompanion(client, companionMemory(id)),
  };
  currentRoom.set(session);
  client.join();
  return session;
}
