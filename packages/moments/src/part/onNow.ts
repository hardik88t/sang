import type { RoomContext } from '@sang/room';

/** What the chat and the reactions ask of the playback part. */
export interface PlaybackPart {
  /** The film that is on, by its key, and its place now in seconds. */
  onNow(): { film: string; at: number } | null;
}

/** In a room that plays no films, nothing is on. */
export function onNow(ctx: RoomContext): { film: string; at: number } | null {
  try {
    return ctx.part<PlaybackPart>('playback').onNow();
  } catch {
    return null;
  }
}
