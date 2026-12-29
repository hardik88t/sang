import { makeCall } from '@sang/call/part';
import type { MakePart } from '@sang/room';
import { TestRoom, type TestRoomOptions } from '@sang/room/testing';
import { makeChat, makeReactions, type PlaybackPart } from '../src/part/index.ts';

/** What is on, as the playback part would say. */
export const onNow: { film: string | null; at: number } = { film: 'f1', at: 83.4 };

const makeFilm: MakePart = () =>
  ({
    name: 'playback',
    accepts: {},
    restore: () => {},
    snapshot: () => null,
    message: () => {},
    onNow: () => (onNow.film ? { film: onNow.film, at: onNow.at } : null),
  }) satisfies PlaybackPart & ReturnType<MakePart>;

export function filmNight(options: TestRoomOptions = {}): TestRoom {
  onNow.film = 'f1';
  onNow.at = 83.4;
  return new TestRoom({ parts: [makeFilm, makeChat, makeReactions, makeCall], ...options });
}
