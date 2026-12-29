// Making a film's picture and sound again: to make it smaller, or because no
// browser plays its picture. That takes hours for a long film, so it's done in
// pieces of a few minutes, and each one is kept as soon as it's made. A converter
// that stops costs one piece, not the film.
//
//   cuts     where to cut it: between two frames, a little before one the film can start at
//   pieces   the picture, one piece after another
//   sound    every sound track, in one go, so there's nothing to hear at the cuts
//   join     the pieces and the sound in one film, as they are

import { budget, type Goal } from './converter-contract.ts';
import { Fail, Trouble } from './failure.ts';
import type { CopyWork, ShrinkWork } from './job.ts';
import { captionFacts, captionsFrom, publish } from './make.ts';
import { sure } from './sure.ts';
import { type Ctx, type Next, whole } from './work.ts';

type Making = Ctx<ShrinkWork | CopyWork>;

const LEAST_RATE = 100; // kbit/s: under this there's no picture to speak of
const SURE_AFTER = 0.25; // of the film: from here on the size it will have can be told

export async function lookFirst(ctx: Ctx<ShrinkWork>): Promise<Next> {
  const { work } = ctx;
  work.look = sure((await ctx.ask('look', () => ({ do: 'look', in: whole(work.remake.from) }))).look);
  if (!work.look.picture) throw new Fail('no_picture');
  await ctx.save();
  return 'cuts';
}

const isShrink = (ctx: Making): ctx is Ctx<ShrinkWork> => ctx.work.kind === 'shrink';

/** Seconds of one processor for each second of film, measured with apps/converter on films with 1920 x 1080 pixels. */
const EFFORT = { everywhere: { 1080: 1.8, 720: 0.9, 480: 0.5 }, small: { 1080: 2.5, 720: 1.2, 480: 0.8 } };

/** About how many seconds of one processor it takes. A film with fewer lines than asked takes less. */
export function effortOf(
  { height = 1080, everywhere }: Goal,
  film: { seconds: number; height: number | null },
): number {
  const lines = film.height && film.height <= 480 ? 480 : film.height && film.height <= 720 ? 720 : 1080;
  const most = Math.min(height, lines) as keyof typeof EFFORT.small;
  return Math.round(film.seconds * EFFORT[everywhere ? 'everywhere' : 'small'][most]);
}

/** What the goal leaves for the picture and each sound track. */
function plan({ work }: Making) {
  const { goal } = sure(work.remake);
  const { audio, seconds } = sure(work.look);
  if (!(seconds > 0)) throw new Fail('no_length');
  if (sure(sure(work.look).picture).profile5) throw new Fail('colours_unknown');
  const rates = budget(goal, seconds, audio);
  if (rates.picture < LEAST_RATE) throw new Fail(goal.height ? 'no_smaller' : 'too_long_to_fit');
  return rates;
}

export async function cuts(ctx: Making): Promise<Next> {
  const {
    work,
    limits: { pieceSeconds },
  } = ctx;
  const remake = sure(work.remake);
  plan(ctx);
  const made = await ctx.ask('cuts', () => ({ do: 'cuts', in: whole(remake.from), every: pieceSeconds }));
  remake.cuts = made.cuts ?? [];
  remake.startsAt = made.startsAt ?? 0;
  await ctx.save();
  return 'pieces';
}

export async function pieces(ctx: Making): Promise<Next> {
  const {
    work,
    job,
    ports: { book },
  } = ctx;
  const remake = sure(work.remake);
  const { goal, from: source } = remake;
  const all = sure(remake.cuts);
  const { seconds } = sure(work.look);
  const rates = plan(ctx);
  while (remake.pieces.length <= all.length) {
    if (!(await book.mayEncode())) throw new Fail('budget_spent');
    const i = remake.pieces.length;
    const from = i ? sure(all[i - 1]).from : 0;
    const to = all[i]?.from ?? null;
    const used = remake.pieces.reduce((n, p) => n + p.size, 0);
    // To fit in a size, what the pieces before didn't use is for the ones to come.
    const left = goal.height
      ? rates.picture
      : Math.min(
          8000,
          Math.max(LEAST_RATE, (rates.picture * 125 * seconds - used) / Math.max(1, seconds - from) / 125),
        );
    const made = await ctx.ask(
      `piece-${i}`,
      (out) => ({
        do: 'piece',
        in: whole(source),
        out,
        from,
        to,
        goal,
        rate: Math.floor(left),
      }),
      {
        out: () => ctx.scrap('piece'),
        size: job.tries ? 'less' : 'large',
        onPct: (pct) => ctx.progress(2 + ((from + (((to ?? seconds) - from) * pct) / 100) / seconds) * 88),
      },
    );
    remake.pieces.push(sure(made.file));
    ctx.moved();
    const size = used + sure(made.file).size;
    const share = (to ?? seconds) / seconds;
    // Hours of work that would only show at the end that it was for nothing.
    if (isShrink(ctx) && share >= SURE_AFTER && size / share >= source.size) throw new Fail('no_smaller');
    // The pieces, and then the film made of them. Making another film of it doesn't count the one it's from.
    await ctx.room((isShrink(ctx) && ctx.work.of !== job.film ? 0 : source.size) + size * 2);
    await ctx.save();
  }
  return 'sound';
}

export async function sound(ctx: Making): Promise<Next> {
  const { work } = ctx;
  const remake = sure(work.remake);
  const rates = plan(ctx).sound;
  if (rates.length) {
    const made = await ctx.ask('sound', (out) => ({ do: 'sound', in: whole(remake.from), out, tracks: rates }), {
      out: () => ctx.scrap('sound'),
      size: 'less',
      onPct: (pct) => ctx.progress(90 + pct * 0.05),
    });
    remake.sound = sure(made.file);
  } else remake.sound = null;
  await ctx.save();
  return 'join';
}

export async function join(ctx: Making): Promise<Next> {
  const { work } = ctx;
  const remake = sure(work.remake);
  const about = sure(work.look);
  // On its own, before the joining, which would otherwise be done again after a restart.
  if (!remake.captions) {
    remake.captions = await captionsOf(ctx);
    await ctx.save();
  }
  const firsts = [sure(remake.startsAt), ...sure(remake.cuts).map((c) => c.first)];
  const made = await ctx.ask(
    'join',
    (out) => ({
      do: 'join',
      out,
      startsAt: sure(remake.startsAt),
      sound: remake.sound ? whole(remake.sound) : null,
      pieces: remake.pieces.map((p, i) => ({
        in: whole(p),
        seconds: firsts[i + 1] === undefined ? null : sure(firsts[i + 1]) - sure(firsts[i]),
      })),
    }),
    { out: () => ctx.name('film'), onPct: (pct) => ctx.progress(95 + pct * 0.04) },
  );
  const file = sure(made.file);
  // The film as it was may go once this one is made, so it has to be all there.
  if (!((made.seconds ?? 0) >= about.seconds - Math.max(5, about.seconds * 0.005)))
    throw new Trouble('converter', 'Some of the film was missing');
  if (isShrink(ctx) && file.size >= remake.from.size) throw new Fail('no_smaller');
  const look = {
    ...about,
    picture: { ...sure(about.picture), height: made.height ?? sure(about.picture).height },
    audio: about.audio.map((a) => ({ ...a, codec: 'aac' })),
  };
  await publish(ctx, { file, type: 'video/mp4', look, seconds: sure(made.seconds), captions: remake.captions });
  if (!isShrink(ctx)) await ctx.erase(remake.from.base);
  return isShrink(ctx) && ctx.work.of === ctx.job.film ? 'end' : 'poster';
}

/** The captions it had, as files of its own: the film they came from may be deleted. */
async function captionsOf(ctx: Making) {
  if (!isShrink(ctx)) {
    const about = sure(ctx.work.look);
    if (!about.captions.some((c) => c.isText)) return [];
    const made = await ctx.ask('captions', () => ({
      do: 'captions',
      in: whole(sure(ctx.work.remake).from),
      captions: captionsFrom(ctx, about),
    }));
    return captionFacts(about, made.captions);
  }
  const { of, captions } = ctx.work;
  if (of === ctx.job.film) return captions;
  const out = [];
  for (const c of captions) {
    const file = await ctx.stored(() => ctx.ports.bucket.get(c.key));
    if (!file) continue;
    const key = ctx.name('captions.vtt');
    const bytes = await file.arrayBuffer();
    await ctx.stored(() => ctx.ports.bucket.put(key, bytes));
    out.push({ ...c, key });
  }
  return out;
}
