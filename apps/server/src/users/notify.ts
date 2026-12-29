import type { UserEvent } from '@sang/protocol';
import { readViewer } from '../auth/viewer.ts';
import type { Env } from '../core/env.ts';
import { errorResponse, refuse } from '../core/errors.ts';
import type { App } from '../core/implement.ts';
import { mustBeOurPage } from '../core/request.ts';

const channelOf = (env: Env, userId: number) => env.USERS.get(env.USERS.idFromName(String(userId)));

/** Tells every open page of this person that something changed. Nobody there: nothing happens. */
export async function notify(env: Env, userId: number, event: UserEvent): Promise<void> {
  await channelOf(env, userId).tell(event);
}

/** Ends what someone still has open outside rooms, after their session was ended. */
export async function endChannel(env: Env, userId: number, session?: string): Promise<void> {
  await channelOf(env, userId).endSockets(session);
}

export function userRoutes(app: App) {
  app.get('/ws/me', async (c) => {
    try {
      const request = c.req.raw;
      if (request.headers.get('upgrade') !== 'websocket')
        return refuse('bad_input', 'This address is for a connection');
      mustBeOurPage(request);
      const { viewer, session } = await readViewer(request, c.env);
      if (!viewer || !session) return refuse('signed_out', 'Sign in first');
      return await channelOf(c.env, viewer.id).fetch('https://user/', {
        headers: { upgrade: 'websocket', 'x-sang-session': session },
      });
    } catch (error) {
      return errorResponse(error, 'GET /ws/me');
    }
  });
}
