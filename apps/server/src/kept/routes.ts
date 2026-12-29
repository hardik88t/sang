import { routes } from '@sang/protocol';
import { type App, implement } from '../core/implement.ts';
import { filmFor, lookAgain } from '../films/open.ts';
import { keepPlayed } from '../library/videos.ts';
import { keepFilm, keptOf, letGo } from './keep.ts';

export function keptRoutes(app: App) {
  const r = routes.kept;

  implement(app, r.get, async ({ env, db, viewer, input }) =>
    keptOf(env, db, viewer, await filmFor(env, db, viewer, input.key, input.room)),
  );

  implement(app, r.keep, async ({ env, db, viewer, input, request, later }) => {
    const known = await filmFor(env, db, viewer, input.key, input.room);
    // Google says at once what's wrong, how big it is and which version. A link isn't asked: some open only once.
    const film = known.kind === 'drive' ? await lookAgain(env, db, known, request) : known;
    await keepFilm(env, db, viewer, film, new URL(request.url).origin);
    if (film.open || film.kind !== 'link') later(db.run(keepPlayed(viewer.id, film.key)));
    return keptOf(env, db, viewer, film);
  });

  implement(app, r.remove, async ({ env, db, viewer, input }) => {
    const film = await filmFor(env, db, viewer, input.key, input.room);
    await letGo(env, db, viewer, film);
    return keptOf(env, db, viewer, film);
  });
}
