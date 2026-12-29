import type { Context } from '../core/implement.ts';
import { notify } from '../users/notify.ts';

/** Their other pages look again. */
export const libraryChanged = ({ env, later }: Pick<Context, 'env' | 'later'>, userId: number) =>
  later(notify(env, userId, { t: 'library.changed', rev: Date.now() }));
