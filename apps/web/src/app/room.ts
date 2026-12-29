import { createStore, type Readable } from '@sang/kit';
import { RoomClient } from '@sang/room-client';
import { deviceName } from './device.ts';
import { socketTo } from './events.ts';

/**
 * The room this page is in. It lives outside the pages, so the film and the call go on while someone
 * looks through the Library. Every feature adds its own side of the room here, made before `join`.
 */
export interface RoomSession {
  readonly id: string;
  readonly client: RoomClient;
}

const current = createStore<RoomSession | null>(null);
export const currentRoom: Readable<RoomSession | null> = current;

const memory = (id: string) => ({
  get: () => sessionStorage.getItem(`room:${id}`),
  set: (resume: string | null) =>
    resume === null ? sessionStorage.removeItem(`room:${id}`) : sessionStorage.setItem(`room:${id}`, resume),
});

/** Goes into a room, leaving the one before. In that room already: nothing happens. */
export function enterRoom(id: string): RoomSession {
  const now = current.get();
  if (now?.id === id && now.client.status.get().is !== 'ended') return now;
  now?.client.leave();
  const client = new RoomClient({
    connect: socketTo(`/ws/rooms/${encodeURIComponent(id)}`),
    device: deviceName(),
    memory: memory(id),
  });
  const session: RoomSession = { id, client };
  current.set(session);
  client.join();
  return session;
}

export function leaveRoom() {
  current.get()?.client.leave();
  current.set(null);
}
