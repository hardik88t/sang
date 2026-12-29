import { routes } from '@sang/protocol';
import { refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { keepPlayed } from '../library/videos.ts';
import { addressOf, filmFor, lookAgain, playable, versionOf } from './open.ts';
import { saveOwnProgress } from './progress.ts';

export function filmRoutes(app: App) {
  const r = routes.films;

  implement(app, r.open, async ({ env, db, viewer, input, request, later }) => {
    let film = await filmFor(env, db, viewer, input.key, input.room);
    if (input.again) film = await lookAgain(env, db, film, request);
    const answer = playable(env, film);
    // A friend's private link stays theirs: seeing it in their room doesn't put it in anyone's Library.
    if (film.open || film.kind !== 'link') later(db.run(keepPlayed(viewer.id, film.key)));
    return answer;
  });

  implement(app, r.progress, async ({ db, viewer, input }) => {
    await saveOwnProgress(db, viewer, input);
    return undefined;
  });

  implement(app, r.address, async ({ env, db, viewer, input }) => {
    const film = await filmFor(env, db, viewer, input.key, input.room);
    if (versionOf(film) !== input.version) refuse('gone', 'This film’s file has changed. Open it again');
    return addressOf(env, film);
  });
}
