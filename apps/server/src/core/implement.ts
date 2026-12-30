import type { Route, RouteChecked, RouteOutput, Viewer } from '@sang/protocol';
import { pathNames } from '@sang/protocol';
import type { Said } from '@sang/words';
import type { Hono } from 'hono';
import * as z from 'zod/mini';
import { readViewer } from '../auth/viewer.ts';
import { checkLimit } from '../limits/index.ts';
import { type Db, database } from './db.ts';
import type { Env } from './env.ts';
import { errorResponse, refuse } from './errors.ts';
import { mustBeOurPage, readJson } from './request.ts';

export type App = Hono<{ Bindings: Env }>;

/** What a handler works with. Everything in it has been checked. */
export interface Context<R extends Route = Route> {
  env: Env;
  db: Db;
  input: RouteChecked<R>;
  viewer: R['auth'] extends 'none' ? Viewer | null : Viewer;
  /** The public id of the session, when signed in. */
  session: string | null;
  request: Request;
  /** For the answer: a cookie, a cache rule. */
  headers: Headers;
  /** Work that may go on after the answer. */
  later(work: Promise<unknown>): void;
}

/** Makes one route of the contract work: who may call it, what it takes and what it answers are settled here. */
export function implement<R extends Route>(
  app: App,
  route: R,
  handler: (ctx: Context<R>) => RouteOutput<R> | Promise<RouteOutput<R>>,
) {
  app.on(route.method, route.path, async (c) => {
    try {
      const request = c.req.raw;
      if (route.method !== 'GET') mustBeOurPage(request);
      const { viewer, session } = await readViewer(request, c.env);
      if (route.auth !== 'none' && !viewer) refuse('signed_out', 'Sign in first');
      if (route.auth === 'admin' && viewer?.role !== 'admin') refuse('not_allowed', 'Only the admin can do this');
      if (route.limit) await checkLimit(c.env, route.limit, request, viewer);

      const headers = new Headers({ 'cache-control': 'no-store' });
      const names = Object.fromEntries(pathNames(route.path).map((name) => [name, c.req.param(name) ?? '']));
      const ctx = {
        env: c.env,
        db: database(c.env),
        input: { ...(await readInput(route, request)), ...names },
        viewer,
        session,
        request,
        headers,
        later: (work: Promise<unknown>) => c.executionCtx.waitUntil(work),
      } as unknown as Context<R>;

      const answer = await handler(ctx);
      if (!route.out) return new Response(null, { status: 204, headers });
      // Only what the contract names leaves the server, whatever a handler returns.
      return Response.json(z.parse(route.out, answer), { headers });
    } catch (error) {
      return errorResponse(error, `${route.method} ${route.path}`);
    }
  });
}

async function readInput(route: Route, request: Request): Promise<Record<string, unknown>> {
  if (!route.in) return {};
  const inUrl = route.method === 'GET' || route.method === 'DELETE';
  const given = inUrl ? Object.fromEntries(new URL(request.url).searchParams) : await readJson(request);
  const read = z.safeParse(route.in, given);
  if (read.success) return read.data as Record<string, unknown>;
  const issue = read.error.issues[0];
  const field = issue?.path.join('.');
  // The protocol says each of its own as `Said`, and zod's is 'Invalid input'.
  const text = (issue?.message as Said | undefined) || 'Something is missing';
  return refuse('bad_input', text, field ? { field } : {});
}
