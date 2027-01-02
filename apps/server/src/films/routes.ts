import { routes } from '@sang/protocol';
import { database } from '../core/db.ts';
import { errorResponse, refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { videosByKey } from '../library/lists.ts';
import { isKey } from '../library/rows.ts';
import { isForThem, keepPlayed } from '../library/videos.ts';
import { addressOf, sendMedia } from './address.ts';
import { marksIn, putMark, takeMark } from './marks.ts';
import { versionOf } from './mime.ts';
import { filmFor, lookAgain, lookOnce, openInRoom, playable, soundsWith } from './open.ts';
import { playsAgain, saveOwnProgress } from './progress.ts';

export function filmRoutes(app: App) {
  // The address is the permission: it was signed for someone who may see the film.
  app.on(['GET', 'HEAD'], '/media/:token', async (c) => {
    try {
      const later = (work: Promise<unknown>) => c.executionCtx.waitUntil(work);
      return await sendMedia(c.env, database(c.env), c.req.query('t') ?? c.req.param('token') ?? '', c.req.raw, later);
    } catch (error) {
      return errorResponse(error, 'GET /media/:token');
    }
  });

  const r = routes.films;

  implement(app, r.cards, async ({ env, db, viewer, input }) => {
    const keys = input.keys.split(',').filter(isKey);
    const there = input.room ? await openInRoom(env, db, viewer, keys, input.room) : new Map();
    return { videos: await videosByKey(db, viewer, keys, [...there.keys()]) };
  });

  implement(app, r.open, async ({ env, db, viewer, session, input, request, later }) => {
    const known = await filmFor(env, db, viewer, input.key, input.room);
    const film = await (input.again ? lookAgain : lookOnce)(env, db, known, request);
    const audio = await soundsWith(env, db, viewer, film, { session, request }, input.room);
    const answer = await playable(env, film, { session, request }, { who: viewer.username, audio });
    if (film.forgotten) await db.run(playsAgain(viewer.id, film.key));
    // A friend's private link stays theirs: seeing it in their room doesn't put it in anyone's Library.
    if (isForThem(film)) later(db.run(keepPlayed(viewer.id, film.key)));
    return answer;
  });

  implement(app, r.progress, async ({ db, viewer, input }) => {
    await saveOwnProgress(db, viewer, input);
    return undefined;
  });

  implement(app, r.marks, async ({ db, viewer, input }) => ({ marks: await marksIn(db, viewer.id, input.key) }));
  implement(app, r.mark, async ({ env, db, viewer, input }) => {
    if (!input.on) await takeMark(db, viewer.id, input.key, input.at);
    else await putMark(db, viewer.id, (await filmFor(env, db, viewer, input.key, input.room)).key, input.at);
    return { marks: await marksIn(db, viewer.id, input.key) };
  });

  implement(app, r.address, async ({ env, db, viewer, session, input, request }) => {
    const film = await filmFor(env, db, viewer, input.key, input.room);
    if (versionOf(film) !== input.version) refuse('gone', 'This film’s file has changed. Open it again');
    return addressOf(env, film, { session, request, tv: input.tv });
  });
}
