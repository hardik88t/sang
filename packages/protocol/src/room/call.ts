import type { Accepts, MessageOf } from './envelope.ts';

// Owner: the calls and room experience thread. Types start with `call.`.

export const callAccepts = {} satisfies Accepts;
export type CallIn = MessageOf<typeof callAccepts>;
export type CallOut = never;
