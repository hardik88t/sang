import type { Accepts, MessageOf } from './envelope.ts';

// Owner: the playback thread. Types start with `pb.`.

export const playbackAccepts = {} satisfies Accepts;
export type PlaybackIn = MessageOf<typeof playbackAccepts>;
export type PlaybackOut = never;
