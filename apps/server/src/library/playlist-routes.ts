import { randomId } from '@sang/kit';
import { MOST_IN_PLAYLIST, routes, type Viewer } from '@sang/protocol';
import { eq } from 'drizzle-orm';
import { may } from '../access/rules.ts';
import type { Db } from '../core/db.ts';
import { refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { playlists } from '../db/schema/index.ts';
import { findRoom } from '../rooms/repo.ts';
import { libraryChanged, playlistChanged, whoShows } from './changed.ts';
import { keysIn } from './lists.ts';
import {
  deletePlaylist,
  findPlaylist,
  hideVideos,
  listPlaylists,
  makePlaylist,
  managePlaylist,
  moveVideo,
  ownList,
  playlistDetails,
  roomPlaylistsOf,
  takeOut,
} from './playlists.ts';
import { isKey } from './rows.ts';
import { googleOf, tell } from './sites.ts';
import { refreshSource } from './sources.ts';
import { putIn } from './videos.ts';

async function ownerOnly(db: Db, viewer: Viewer, id: string, what: string) {
  const found = await findPlaylist(db, viewer, id);
  return may('playlist', found.role, 'level') ? found : refuse('not_allowed', `Only whoever made the playlist ${what}`);
}

export function playlistRoutes(app: App) {
  const r = routes.playlists;

  implement(app, r.list, async ({ db, viewer, input }) => {
    const having = (input.with ?? '').split(',').filter(isKey);
    if (input.room) {
      const { room } = await findRoom(db, viewer, input.room);
      const chosen = await roomPlaylistsOf(db, viewer, room);
      if (chosen) return { playlists: chosen };
    }
    return { playlists: await listPlaylists(db, viewer, having) };
  });

  implement(app, r.create, async (ctx) => {
    const { db, viewer, input } = ctx;
    const id = await makePlaylist(db, viewer, input);
    if (input.keys?.length) await putIn(db, viewer, { id, ownerId: viewer.id }, input.keys);
    libraryChanged(ctx, viewer.id);
    return playlistDetails(viewer, await findPlaylist(db, viewer, id));
  });

  implement(app, r.get, async ({ db, viewer, input }) =>
    playlistDetails(viewer, await findPlaylist(db, viewer, input.id)),
  );

  implement(app, r.change, async (ctx) => {
    const { db, viewer, input } = ctx;
    const { row } =
      input.visibility === undefined
        ? await managePlaylist(db, viewer, input.id)
        : await ownerOnly(db, viewer, input.id, 'chooses who sees it');
    const change = {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.visibility === undefined ? {} : { visibility: input.visibility }),
    };
    if (Object.keys(change).length) await db.update(playlists).set(change).where(eq(playlists.id, row.id));
    playlistChanged(ctx, row);
    return playlistDetails(viewer, await findPlaylist(db, viewer, input.id));
  });

  implement(app, r.remove, async (ctx) => {
    const { row } = await managePlaylist(ctx.db, ctx.viewer, ctx.input.id);
    const shownTo = await whoShows(ctx.db, row); // asked before it's gone from their rooms too
    await deletePlaylist(ctx.db, row);
    libraryChanged(ctx, ...shownTo);
    return undefined;
  });

  implement(app, r.put, async (ctx) => {
    const { db, viewer, input } = ctx;
    const { row } = await ownList(db, viewer, input.id);
    let keys = input.keys ?? [];
    if (input.playlist) {
      await findPlaylist(db, viewer, input.playlist);
      keys = [...keys, ...(await keysIn(db, viewer, input.playlist))];
    }
    if (!keys.length) refuse('bad_input', 'Which videos?');
    const put = await putIn(db, viewer, row, keys);
    if (!put.added) {
      if (put.left) refuse('full', `A playlist holds up to ${MOST_IN_PLAYLIST} videos`);
      if (!put.already) refuse('gone', 'Those videos aren’t there any more, or they’re private');
    }
    if (put.added) playlistChanged(ctx, row);
    return put;
  });

  implement(app, r.takeOut, async (ctx) => {
    const { row } = await ownList(ctx.db, ctx.viewer, ctx.input.id);
    const removed = await takeOut(ctx.db, row.id, ctx.input.keys);
    playlistChanged(ctx, row);
    return { removed };
  });

  implement(app, r.move, async (ctx) => {
    const { row } = await ownList(ctx.db, ctx.viewer, ctx.input.id);
    await moveVideo(ctx.db, row.id, ctx.input.key, ctx.input.after);
    playlistChanged(ctx, row);
    return undefined;
  });

  implement(app, r.hide, async (ctx) => {
    const { row } = await managePlaylist(ctx.db, ctx.viewer, ctx.input.id);
    await ctx.db.run(hideVideos(row.id, ctx.input.keys, ctx.input.hidden));
    playlistChanged(ctx, row);
    return undefined;
  });

  implement(app, r.refresh, async (ctx) => {
    const { db, env, viewer, input, request } = ctx;
    const { row } = await managePlaylist(db, viewer, input.id);
    const { sourceId, follows, ref } = row;
    if (!sourceId || !follows || !ref) return refuse('bad_input', 'This playlist doesn’t follow anything');
    const problem = await refreshSource(db, { id: sourceId, kind: follows, ref }, googleOf(env, request));
    playlistChanged(ctx, row);
    if (problem) tell(problem);
    return playlistDetails(viewer, await findPlaylist(db, viewer, input.id));
  });

  implement(app, r.newLink, async ({ db, viewer, input }) => {
    const { row } = await ownerOnly(db, viewer, input.id, 'chooses who sees it');
    const share = randomId(20);
    await db.update(playlists).set({ shareKey: share }).where(eq(playlists.id, row.id));
    return { share };
  });
}
