import { routes } from '@sang/protocol';
import { database } from '../core/db.ts';
import { errorResponse, refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { readSigned } from '../core/sign.ts';
import { videosByKey } from '../library/lists.ts';
import { isKey } from '../library/rows.ts';
import { keepPlayed } from '../library/videos.ts';
import { findRoom } from '../rooms/repo.ts';
import { addressOf, filmFor, lookAgain, lookOnce, MEDIA, type MediaToken, playable, versionOf } from './open.ts';
import { saveOwnProgress } from './progress.ts';
import { sendZipped } from './zipped.ts';

export function filmRoutes(app: App) {
  // The address is the permission: it was signed for someone who may see the film, and it ends by itself.
  app.on(['GET', 'HEAD'], '/media/:token', async (c) => {
    try {
      const says = await readSigned<MediaToken>(c.env, MEDIA, c.req.param('token') ?? '');
      if (!says) return refuse('gone', 'This address has ended. Open the film again');
      return await sendZipped(database(c.env), says, c.req.raw, (work) => c.executionCtx.waitUntil(work));
    } catch (error) {
      return errorResponse(error, 'GET /media/:token');
    }
  });

  const r = routes.films;

  implement(app, r.cards, async ({ env, db, viewer, input }) => {
    const keys = input.keys.split(',').filter(isKey);
    let there: string[] = [];
    if (input.room) {
      const { room } = await findRoom(db, viewer, input.room);
      there = await env.ROOMS.get(env.ROOMS.idFromName(room.id)).holding(viewer.username, keys);
    }
    return { videos: await videosByKey(db, viewer, keys, there) };
  });

  implement(app, r.open, async ({ env, db, viewer, input, request, later }) => {
    const known = await filmFor(env, db, viewer, input.key, input.room);
    const film = await (input.again ? lookAgain : lookOnce)(env, db, known, request);
    const answer = await playable(env, film, request);
    // A friend's private link stays theirs: seeing it in their room doesn't put it in anyone's Library.
    if (film.open || film.kind !== 'link') later(db.run(keepPlayed(viewer.id, film.key)));
    return answer;
  });

  implement(app, r.progress, async ({ db, viewer, input }) => {
    await saveOwnProgress(db, viewer, input);
    return undefined;
  });

  implement(app, r.address, async ({ env, db, viewer, input, request }) => {
    const film = await filmFor(env, db, viewer, input.key, input.room);
    if (versionOf(film) !== input.version) refuse('gone', 'This film’s file has changed. Open it again');
    return addressOf(env, film, request);
  });
}
