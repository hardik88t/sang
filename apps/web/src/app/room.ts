import type { CallSession } from '@sang/call/web';
import { createStore, type Readable } from '@sang/kit';
import type { ChatClient, ReactionsClient } from '@sang/moments/web';
import type { RoomClient } from '@sang/room-client';
import type { Companion } from '@/features/companion/companion.ts';
import type { Playback } from '@/features/playback/playback.ts';

/**
 * The room this page is in. It lives outside the pages, so the film and the call go on while someone
 * looks through the Library. Made in features/room/enter.ts, which loads with the room: this file is in
 * everybody's first download, so it holds no more than what the rest of the app has to know.
 */
export interface RoomSession {
  readonly id: string;
  readonly client: RoomClient;
  /** The film and the queue. */
  readonly playback: Playback;
  readonly call: CallSession;
  readonly chat: ChatClient;
  readonly reactions: ReactionsClient;
  readonly companion: Companion;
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
