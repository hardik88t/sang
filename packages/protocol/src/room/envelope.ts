import type * as z from 'zod/mini';

/** The messages one part of a room takes: its type to what it carries (without `t`). */
export type Accepts = Record<string, z.ZodMiniType>;

/** zod calls what an empty object holds `Record<string, never>`, and that would rule out `t`. */
type Fields<O> = string extends keyof O ? unknown : O;

/** `{ 'call.leave': z.object({}) }` gives `{ t: 'call.leave' }`. */
export type MessageOf<A extends Accepts> = {
  [T in keyof A & string]: { t: T } & Fields<z.output<A[T]>>;
}[keyof A & string];

/** A page may put a `cid` on any message: the room answers `room.ack` once and takes a repeat only once. */
export type Sent<M> = M & { cid?: string };
