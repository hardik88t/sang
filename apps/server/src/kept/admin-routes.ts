import { routes } from '@sang/protocol';
import { noteDeed } from '../admin/log.ts';
import { type App, implement } from '../core/implement.ts';
import { clear, clearing } from './clean.ts';
import { stopJobs } from './jobs.ts';
import { deleteEverywhere, keepFor, lookAtStorage, makeOnlyMine, storedFilm } from './shelf.ts';
import { shrink, waysFor } from './shrink.ts';
import { deleteKept } from './space.ts';

/** The admin's side of the films Sang keeps. `auth: 'admin'` in the contract lets only admins in here. */
export function storageRoutes(app: App) {
  const r = routes.storage;

  implement(app, r.look, ({ env, viewer, input }) => lookAtStorage(env, viewer, input));

  implement(app, r.clearing, ({ env }) => clearing(env));
  implement(app, r.clear, async ({ env, db, viewer, input }) => {
    const bytes = await clear(env, input.ids);
    await noteDeed(db, viewer.username, 'storage.clear', null, String(bytes));
    return { bytes };
  });

  implement(app, r.keep, async ({ db, input }) => {
    await keepFor(db, input.id, input.keep);
    return undefined;
  });

  implement(app, r.onlyMine, async ({ env, db, viewer, input }) => {
    const film = await storedFilm(db, viewer, input.id);
    await makeOnlyMine(env, viewer, film);
    await noteDeed(db, viewer.username, 'film.mine', film.by, film.title);
    return undefined;
  });

  implement(app, r.ways, ({ env, db, viewer, input }) => waysFor(env, db, viewer, input.id));
  implement(app, r.shrink, async ({ env, db, viewer, input, request }) => {
    await shrink(env, db, viewer, input, new URL(request.url).origin);
    return undefined;
  });
  implement(app, r.stopShrink, async ({ env, db, input }) => {
    // The film stays as it was. A second one that was on its way goes.
    await stopJobs(env, db, input.id, 'shrink');
    return undefined;
  });

  implement(app, r.remove, async ({ env, db, viewer, input }) => {
    const film = await storedFilm(db, viewer, input.id);
    await deleteKept(env, [film.id]);
    return undefined;
  });

  implement(app, r.removeFilm, async ({ env, db, viewer, input }) => {
    const film = await storedFilm(db, viewer, input.id);
    await deleteEverywhere(env, film);
    await noteDeed(db, viewer.username, 'film.remove', film.by, film.title);
    return undefined;
  });
}
