import type { CallSession } from '@sang/call/web';
import { createStore, type Store } from '@sang/kit';
import type { ChatClient, ReactionsClient } from '@sang/moments/web';
import type { RoomClient } from '@sang/room-client';
import type { Companion } from '@/features/companion/companion.ts';

/**
 * The room this page is in. It lives outside the pages, so the film and the call go on while someone
 * looks through the Library. Every feature's side of it is made in enterRoom.ts, which only a room's
 * page loads: here are the types alone.
 */
export interface RoomSession {
  readonly id: string;
  readonly client: RoomClient;
  readonly call: CallSession;
  readonly chat: ChatClient;
  readonly reactions: ReactionsClient;
  readonly companion: Companion;
}

export const currentRoom: Store<RoomSession | null> = createStore<RoomSession | null>(null);

export function leaveRoom() {
  currentRoom.get()?.client.leave();
  currentRoom.set(null);
}
