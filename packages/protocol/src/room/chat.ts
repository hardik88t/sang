import type { Accepts, MessageOf } from './envelope.ts';

// Owner: the calls and room experience thread. Types start with `chat.`.

export const chatAccepts = {} satisfies Accepts;
export type ChatIn = MessageOf<typeof chatAccepts>;
export type ChatOut = never;
