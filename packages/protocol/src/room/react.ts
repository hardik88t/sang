import type { Accepts, MessageOf } from './envelope.ts';

// Owner: the calls and room experience thread. Types start with `react.`.

export const reactAccepts = {} satisfies Accepts;
export type ReactIn = MessageOf<typeof reactAccepts>;
export type ReactOut = never;
