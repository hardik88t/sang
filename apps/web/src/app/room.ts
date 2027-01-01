import type { CallSession } from '@sang/call/web';
import { createStore, type Readable } from '@sang/kit';
import type { ChatClient, ReactionsClient } from '@sang/moments/web';
import type { Doing } from '@sang/protocol';
import type { RoomClient } from '@sang/room-client';
import type { Companion } from '@/features/companion/companion.ts';
import type { WatchPlace } from '@/features/library/places.ts';
import type { Playback } from '@/features/playback/playback.ts';

/**
 * The room this page is in, or the film someone watches alone: one of them at most. It lives outside the
 * pages, so the film and the call go on while someone looks through the Library. Made in features/room/enter.ts,
 * which loads with the room: this file is in everybody's first download, so it holds no more than what the rest
 * of the app has to know.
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
  /** How the film goes on each device here that said so, by member. */
  readonly doing: Readable<Readonly<Record<string, Doing>>>;
  /** Leaves the room, and stops everything that belongs to it. */
  end(): void;
}

/** Watching alone: a room inside this page. Made in features/alone/session.ts, and drawn beside the pages too. */
export interface AloneSession {
  readonly playback: Playback;
  /** Which film the page is about: the one picked while it opens, then whichever is on. */
  readonly film: Readable<AloneFilm>;
  /** Puts a film on. A newer pick wins, whatever comes back first. */
  play(pick: Pick): void;
  end(): void;
}
export type AloneFilm = { is: 'opening' | 'on'; key: string } | { is: 'failed'; key: string; text: string };
/** What an address of /watch asks for. */
export interface Pick extends WatchPlace {
  key: string;
}

const current = createStore<RoomSession | null>(null);
export const currentRoom: Readable<RoomSession | null> = current;
const alone = createStore<AloneSession | null>(null);
export const currentAlone: Readable<AloneSession | null> = alone;

/** The room before it, if there was one, is left, and so is a film they watched alone. */
export function setRoom(session: RoomSession) {
  stopAlone();
  current.get()?.end();
  current.set(session);
}
export function setAlone(session: AloneSession) {
  leaveRoom();
  stopAlone();
  alone.set(session);
}
export function stopAlone() {
  alone.get()?.end();
  alone.set(null);
}

export function leaveRoom() {
  current.get()?.end();
  current.set(null);
}
