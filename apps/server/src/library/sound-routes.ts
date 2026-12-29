import { routes } from '@sang/protocol';
import { type App, implement } from '../core/implement.ts';
import { eraseLeft } from '../kept/space.ts';
import { libraryChanged } from './changed.ts';
import { addSound, finishSound, lookAtSounds, removeSound, takePiece } from './sounds.ts';

export function soundRoutes(app: App) {
  const r = routes.sounds;

  implement(app, r.get, ({ env, viewer, input }) => lookAtSounds(env, viewer, input.key));

  implement(app, r.add, ({ env, viewer, input }) => addSound(env, viewer, input));

  implement(app, r.piece, async ({ env, viewer, input, request }) => {
    await takePiece(env, viewer, input, request);
    return undefined;
  });

  implement(app, r.done, async (ctx) => {
    await finishSound(ctx.env, ctx.viewer, ctx.input.id);
    libraryChanged(ctx, ctx.viewer.id);
    return undefined;
  });

  implement(app, r.remove, async (ctx) => {
    const { env, db, viewer, input, later } = ctx;
    await removeSound(db, viewer, input.id);
    later(eraseLeft(env));
    libraryChanged(ctx, viewer.id);
    return undefined;
  });
}
