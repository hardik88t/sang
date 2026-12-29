import * as z from 'zod/mini';
import type { Accepts, MessageOf } from './envelope.ts';
import { Count, MemberId, Secs } from './playback.ts';

// Owner: the playback thread. Types start with `q.`.

/** Videos waiting at once, and as many remembered from before. */
export const QUEUE_MAX = 50;
/** The key of a film shared from a device starts so. Nobody can ask for one by its key. */
export const SHARED = 'shared:';

const text = (most: number) =>
  z.pipe(
    z.string(),
    z.transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, most)),
  );

/** A video someone asks for. `key` says where it is (yt:…, drive:…, url:…). */
export const Item = z.object({
  key: z.string().check(
    z.minLength(1),
    z.maxLength(64),
    z.refine((key) => !key.startsWith(SHARED)),
  ),
  /** What it's called until it is opened. */
  title: text(140),
});
export type Item = z.infer<typeof Item>;
const Items = z.array(Item).check(z.maxLength(500));

export const QueueCommand = z.discriminatedUnion('do', [
  /** Puts a film on. `queue`: the rest of its playlist, which comes before what waits already. */
  z.object({
    do: z.literal('put'),
    item: Item,
    pos: z.optional(Secs),
    play: z.optional(z.boolean()),
    queue: z.optional(z.object({ items: Items, earlier: Items, name: z.optional(text(60)) })),
  }),
  z.object({ do: z.literal('next') }),
  z.object({ do: z.literal('jump'), item: MemberId }),
  z.object({
    do: z.literal('add'),
    items: Items.check(z.minLength(1)),
    /** Before what is there. */
    first: z.optional(z.boolean()),
    /** The playlist they are from. */
    name: z.optional(text(60)),
  }),
  z.object({ do: z.literal('move'), item: MemberId, before: z.nullable(MemberId) }),
  z.object({ do: z.literal('remove'), item: MemberId }),
  z.object({ do: z.literal('clear') }),
  /** A film from this device, straight to the others. */
  z.object({ do: z.literal('share'), title: text(140) }),
  z.object({ do: z.literal('unshare') }),
]);
export type QueueCommand = z.infer<typeof QueueCommand>;

export const queueAccepts = {
  'q.cmd': z.object({ id: Count, turn: Count, cmd: QueueCommand }),
} satisfies Accepts;
export type QueueIn = MessageOf<typeof queueAccepts>;

/** `id` is its own, so the same video can be in the queue twice. */
export interface QueueItem extends Item {
  id: string;
  by: { account: string; name: string };
}
export interface QueueState {
  now: QueueItem | null;
  items: QueueItem[];
  /** In the order they were on, the latest last. */
  earlier: QueueItem[];
}
export type QueueOut = { t: 'q.state' } & QueueState;
