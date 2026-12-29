// Making a film that's here play on every device, and what a page wants to know
// about it:
//
//   look      what's in it: the picture, sound, captions, chapters
//   film      an MP4 with the picture as it is and every sound track, when browsers don't play it as it came.
//             A picture no browser plays is made again instead (remake.ts)
//   captions  only its captions, when the film itself plays as it is
//   poster    one picture of it

import type { Captions, FilmFacts } from './book.ts';
import { type Look, PLAYS_PICTURE, playsAsIs } from './converter-contract.ts';
import { Fail } from './failure.ts';
import type { File } from './file.ts';
import type { CopyWork, ShrinkWork } from './job.ts';
import { isPlain, typeOf } from './sniff.ts';
import { sure } from './sure.ts';
import { type Ctx, type Next, whole } from './work.ts';

type Copy = Ctx<CopyWork>;

export async function look(ctx: Copy): Promise<Next> {
  const { work } = ctx;
  const raw = sure(work.raw);
  const type = typeOf(sure(work.format));
  if (!ctx.ports.box) {
    await publish(ctx, {
      file: raw,
      type,
      look: null,
      seconds: null,
      note: isPlain(sure(work.format)) ? null : 'converter_off',
    });
    return 'end';
  }
  if (!work.look) {
    work.look = sure((await ctx.ask('look', () => ({ do: 'look', in: whole(raw) }))).look);
    await ctx.save();
  }
  const { picture } = work.look;
  if (!picture) throw new Fail('no_picture');
  // An MKV that has all the right things in it is still an MKV, which not every browser opens.
  const isFine = isPlain(sure(work.format)) && playsAsIs(work.look);
  if ((!isFine && !PLAYS_PICTURE.has(picture.codec)) || (picture.profile5 && work.convert)) {
    // No browser plays this picture, so it's made again: in H.264, which takes up to twice the space at the same quality.
    const most = Math.max(raw.size * 2, work.look.seconds * 190_000);
    await ctx.room(raw.size + most * 2);
    work.remake = { from: raw, goal: { height: 1080, everywhere: true, most }, pieces: [] };
    await ctx.save();
    return 'cuts';
  }
  if (!isFine) {
    await ctx.room(raw.size * 2);
    return 'film';
  }
  await publish(ctx, { file: raw, type, look: work.look, seconds: work.look.seconds || null });
  return textOf(work.look).length ? 'captions' : 'poster';
}

const textOf = (about: Look) => about.captions.filter((c) => c.isText).slice(0, 40);

/** A name for each caption track there will be. */
export const captionsFrom = (ctx: Ctx, about: Look) =>
  textOf(about).map(({ n }) => ({ n, key: ctx.name(`captions-${n}.vtt`) }));

export const captionFacts = (about: Look, made: { n: number; key: string }[] = []): Captions[] =>
  made.flatMap(({ n, key }) => {
    const c = about.captions.find((x) => x.n === n);
    return c ? [{ key, language: c.language, title: c.title, isDefault: c.isDefault, forced: c.forced }] : [];
  });

export async function film(ctx: Copy): Promise<Next> {
  const { work } = ctx;
  const about = sure(work.look);
  const raw = sure(work.raw);
  const made = await ctx.ask(
    'film',
    (out) => ({ do: 'film', in: whole(raw), out, captions: captionsFrom(ctx, about), partial: false }),
    {
      out: () => ctx.name('film'),
      onPct: (pct) => ctx.progress(80 + pct * 0.19),
    },
  );
  await publish(ctx, {
    file: sure(made.file),
    type: 'video/mp4',
    look: about,
    seconds: made.seconds ?? about.seconds,
    captions: captionFacts(about, made.captions),
  });
  await ctx.erase(raw.base);
  return 'poster';
}

/** Only its captions are taken out: the film plays as it is, and is there already. */
export async function captions(ctx: Copy): Promise<Next> {
  const about = sure(ctx.work.look);
  const made = await ctx.ask('captions', () => ({
    do: 'captions',
    in: whole(sure(ctx.work.raw)),
    captions: captionsFrom(ctx, about),
  }));
  await facts(ctx, { captions: captionFacts(about, made.captions) });
  return 'poster';
}

export async function poster(ctx: Ctx<CopyWork | ShrinkWork>): Promise<Next> {
  const { work } = ctx;
  const seconds = work.look?.seconds ?? 0;
  const made = await ctx.ask(
    'poster',
    (key) => ({ do: 'poster', in: whole(sure(work.final)), key, at: Math.min(600, seconds * 0.12) }),
    { out: () => ctx.name('poster.jpg') },
  );
  if (made.poster) await facts(ctx, { poster: made.poster });
  return 'end';
}

export async function facts(ctx: Ctx, set: Partial<FilmFacts>): Promise<void> {
  ctx.check();
  if (!(await ctx.ports.book.film(ctx.job.film, set))) throw new Fail('film_gone');
}

export interface Published {
  state?: 'ready' | 'part';
  file: File;
  type: string;
  look: Look | null;
  seconds: number | null;
  captions?: Captions[];
  half?: FilmFacts['half'];
  note?: FilmFacts['note'];
}

/** The film can be watched from here on. */
export async function publish(
  ctx: Ctx,
  { state = 'ready', file, type, look: about, seconds, captions: some = [], half = null, note = null }: Published,
): Promise<void> {
  const { work } = ctx;
  if (work.kind !== 'zip') work.final = file;
  await facts(ctx, {
    state,
    file,
    type,
    seconds,
    half,
    note,
    captions: some,
    version: sure(file.base.split('/').pop()),
    asIs: work.kind === 'copy' && file.base === work.raw?.base,
    audio: about?.audio ?? [],
    chapters: about?.chapters ?? [],
    height: about?.picture?.height ?? null,
    ...(work.kind === 'copy' ? { print: work.print ?? null } : {}),
  });
  await ctx.save();
}
