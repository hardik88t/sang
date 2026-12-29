import { randomId } from '@sang/kit';
import { routes } from '@sang/protocol';
import { and, eq, sql } from 'drizzle-orm';
import { refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { items } from '../db/schema/index.ts';
import { forgetPlayed, markWatched } from '../films/progress.ts';
import { addLinks } from './add.ts';
import { libraryChanged } from './changed.ts';
import { forHome } from './home.ts';
import { isPlaylist, listVideos } from './lists.ts';
import { findPlaylist } from './playlists.ts';
import { googleOf } from './sites.ts';
import { freshen, isStale } from './sources.ts';
import { changeVideo, forgetShared, openShared, videoDetails } from './video.ts';
import { removeVideos } from './videos.ts';

export function videoRoutes(app: App) {
  const r = routes.library;

  implement(app, r.videos, async (ctx) => {
    const { db, env, viewer, input, request, later } = ctx;
    if (isPlaylist(input.in)) {
      const { row } = await findPlaylist(db, viewer, input.in);
      const { sourceId, follows, ref } = row;
      if (sourceId && follows && ref && isStale(row.checkedAt))
        later(
          freshen(db, { id: sourceId, kind: follows, ref }, googleOf(env, request)).then(
            (changed) => changed && libraryChanged(ctx, viewer.id),
          ),
        );
    }
    return listVideos(db, viewer, input);
  });

  implement(app, r.home, ({ db, viewer }) => forHome(db, viewer));

  implement(app, r.add, async (ctx) => {
    const answer = await addLinks(ctx);
    libraryChanged(ctx, ctx.viewer.id);
    return answer;
  });

  implement(app, r.video, ({ db, viewer, input }) => videoDetails(db, viewer, input.key));

  implement(app, r.change, async (ctx) => {
    const { db, viewer, input } = ctx;
    await changeVideo(db, viewer, input);
    libraryChanged(ctx, viewer.id);
    return videoDetails(db, viewer, input.key);
  });

  implement(app, r.remove, async (ctx) => {
    const { db, viewer, input } = ctx;
    let ownerId = viewer.id;
    if (input.by !== undefined && input.by !== viewer.username) {
      if (viewer.role !== 'admin') refuse('not_allowed', 'Only whoever added it can remove it');
      const [owner] = await db.all<{ id: number }>(sql`SELECT id FROM users WHERE username = ${input.by}`);
      ownerId = owner?.id ?? refuse('gone', `There is no @${input.by} here`);
    }
    const removed = await removeVideos(db, viewer, input.keys, ownerId);
    libraryChanged(ctx, ownerId);
    return { removed };
  });

  implement(app, r.watched, async (ctx) => {
    const { db, viewer, input } = ctx;
    await markWatched(db, viewer, input.keys, input.watched);
    libraryChanged(ctx, viewer.id);
    return undefined;
  });

  implement(app, r.forgetPlayed, async (ctx) => {
    await ctx.db.run(forgetPlayed(ctx.viewer.id, ctx.input.keys));
    libraryChanged(ctx, ctx.viewer.id);
    return undefined;
  });

  implement(app, r.newLink, async ({ db, viewer, input }) => {
    const share = randomId(20);
    const { meta } = await db
      .update(items)
      .set({ shareKey: share })
      .where(and(eq(items.ownerId, viewer.id), eq(items.videoId, input.key)));
    if (!meta.changes) refuse('not_allowed', 'Only whoever added it chooses who sees it');
    return { share };
  });

  implement(app, r.open, ({ db, viewer, input }) => openShared(db, viewer, input.share));

  implement(app, r.forget, async (ctx) => {
    await forgetShared(ctx.db, ctx.viewer, ctx.input.kind, ctx.input.id);
    libraryChanged(ctx, ctx.viewer.id);
    return undefined;
  });
}
