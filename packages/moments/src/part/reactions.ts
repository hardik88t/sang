import { type FilmMarks, type ReactIn, reactAccepts } from '@sang/protocol/room';
import type { MakePart, RoomPart } from '@sang/room';
import { oneEmoji } from '../emojis.ts';
import { withMark } from '../marks.ts';
import { onNow } from './onNow.ts';

/** The reactions over the film: passed on to everyone, and kept by place for the seek bar. */
export const makeReactions: MakePart = (ctx) => {
  let marks: FilmMarks | null = null;
  const part: RoomPart<FilmMarks | null, ReactIn> = {
    name: 'react',
    accepts: reactAccepts,
    restore: (saved) => {
      marks = saved ?? null;
    },
    snapshot: () => marks,
    // Gone with the film.
    greet: () => [{ t: 'react.marks', marks: marks && marks.film === onNow(ctx)?.film ? marks : null }],
    // Each person picks their own reactions, so any one emoji will do. Works with the chat off.
    message({ account, name }, { emoji: picked, size, held, key }) {
      const emoji = oneEmoji(picked);
      if (!emoji) return;
      const now = onNow(ctx);
      const at = Math.floor(now?.at ?? 0);
      if (now) {
        marks = withMark(marks, now.film, at, emoji);
        ctx.changed();
      }
      ctx.send('all', {
        t: 'react.show',
        emoji,
        size,
        ...(held === undefined ? {} : { held }),
        key,
        from: { account, name },
        film: now?.film ?? null,
        at,
      });
    },
  };
  return part;
};
