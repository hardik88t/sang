import { routes } from '@sang/protocol';
import { type App, implement } from '../core/implement.ts';
import { filmFor } from '../films/open.ts';
import { isForThem, keepPlayed } from '../library/videos.ts';
import { keepFilm, keptOf, letGo } from './keep.ts';
import { keepAll, lookFirst } from './keepAll.ts';

export function keptRoutes(app: App) {
  const r = routes.kept;

  implement(app, r.get, async ({ env, db, viewer, input }) =>
    keptOf(env, db, viewer, await filmFor(env, db, viewer, input.key, input.room)),
  );

  implement(app, r.keep, async ({ env, db, viewer, input, request, later }) => {
    const film = await lookFirst(env, db, await filmFor(env, db, viewer, input.key, input.room), request);
    await keepFilm(env, db, viewer, film, new URL(request.url).origin);
    if (isForThem(film)) later(db.run(keepPlayed(viewer.id, film.key)));
    return keptOf(env, db, viewer, film);
  });

  implement(app, r.keepAll, async ({ env, db, viewer, input, request }) => keepAll(env, db, viewer, input.id, request));

  implement(app, r.remove, async ({ env, db, viewer, input }) => {
    const film = await filmFor(env, db, viewer, input.key, input.room);
    await letGo(env, db, viewer, film);
    return keptOf(env, db, viewer, film);
  });
}
