// Whether what came is a task. Only Sang's own server can reach this container, so this isn't about bad people: when
// the two are of different versions for a moment, it says so at once, and not as some error of ffmpeg's. It's checked
// by hand because this image holds no packages at all.
import type { Task } from '@sang/film-jobs/converter';

type Fits = (it: unknown) => boolean;

const text: Fits = (it) => typeof it === 'string' && it.length > 0;
const flag: Fits = (it) => typeof it === 'boolean';
const number: Fits = (it) => typeof it === 'number' && Number.isFinite(it) && it >= 0;
const orNull =
  (fits: Fits): Fits =>
  (it) =>
    it === null || fits(it);
const listOf =
  (fits: Fits, least = 0): Fits =>
  (it) =>
    Array.isArray(it) && it.length >= least && it.every(fits);
const object =
  (shape: Record<string, Fits>): Fits =>
  (it) =>
    typeof it === 'object' &&
    it !== null &&
    Object.entries(shape).every(([name, fits]) => fits((it as Record<string, unknown>)[name]));

const input = object({
  size: number,
  spans: listOf(object({ base: text, size: number, head: number, chunk: number, at: number }), 1),
});
const captions = listOf(object({ n: number, key: text }));
const height: Fits = (it) => it === undefined || it === 480 || it === 720 || it === 1080;

const shapes: { [K in Task['do']]: Fits } = {
  look: object({ in: input }),
  film: object({ in: input, out: text, captions, partial: flag }),
  stream: object({
    picture: listOf(input, 1),
    sound: listOf(object({ files: listOf(input, 1), language: orNull(text), title: orNull(text) })),
    out: text,
  }),
  captions: object({ in: input, captions }),
  poster: object({ in: input, key: text, at: number }),
  cuts: object({ in: input, every: number }),
  piece: object({
    in: input,
    out: text,
    from: number,
    to: orNull(number),
    goal: object({ height, everywhere: flag, most: number }),
    rate: number,
  }),
  sound: object({ in: input, out: text, tracks: listOf(object({ n: number, rate: number, channels: number }), 1) }),
  join: object({
    pieces: listOf(object({ in: input, seconds: orNull(number) }), 1),
    startsAt: number,
    sound: orNull(input),
    out: text,
  }),
};

/** The task in a request's body, or null when it isn't one. */
export function readTask(body: string): Task | null {
  let it: unknown;
  try {
    it = JSON.parse(body);
  } catch {
    return null;
  }
  const name = (it as { do?: unknown } | null)?.do;
  if (typeof name !== 'string' || !Object.hasOwn(shapes, name)) return null;
  return shapes[name as Task['do']](it) ? (it as Task) : null;
}
