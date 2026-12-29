import type { Accepts, MessageOf } from './envelope.ts';

// Owner: the playback thread. Types start with `q.`.

export const queueAccepts = {} satisfies Accepts;
export type QueueIn = MessageOf<typeof queueAccepts>;
export type QueueOut = never;
