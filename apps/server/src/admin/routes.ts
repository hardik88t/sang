import { routes } from '@sang/protocol';
import { makeInvite } from '../auth/links.ts';
import { type App, implement } from '../core/implement.ts';

// Owner: the sign-in thread.

export function adminRoutes(app: App) {
  implement(app, routes.admin.invite, ({ db, viewer }) => makeInvite(db, viewer.id, Date.now()));
}
