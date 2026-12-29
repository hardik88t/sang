import { createStore, type Readable } from '@sang/kit';
import type { RoomClient } from '@sang/room-client';

/**
 * The room this page is in. It lives outside the pages, so the film and the call go on while someone
 * looks through the Library. Made in features/room/enter.ts, which loads with the room: this file is in
 * everybody's first download, so it holds no more than what the rest of the app has to know.
 */
export interface RoomSession {
  readonly id: string;
  readonly client: RoomClient;
  /** Leaves the room, and stops everything that belongs to it. */
  end(): void;
}

const current = createStore<RoomSession | null>(null);
export const currentRoom: Readable<RoomSession | null> = current;

/** The room before it, if there was one, is left. */
export function setRoom(session: RoomSession) {
  current.get()?.end();
  current.set(session);
}

export function leaveRoom() {
  current.get()?.end();
  current.set(null);
}
