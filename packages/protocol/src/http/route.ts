import type * as z from 'zod/mini';

// The HTTP contract, as data. The server makes its handlers from it
// (apps/server/src/core/implement.ts) and the page its calls
// (apps/web/src/app/api.ts), so neither writes an address by hand.

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
/** Who may call it. What they may see of one thing is decided by the server's access module. */
export type Auth = 'none' | 'user' | 'admin';
/**
 * What a call counts against (apps/server/src/limits). signIn: guesses at a secret. door: looking for a
 * room or a link by its address. write: any change. lookup: makes the server ask Drive, YouTube or a link.
 * relay: passes bytes on.
 */
export type Limit = 'signIn' | 'door' | 'write' | 'lookup' | 'relay';
type Schema = z.ZodMiniType;

export interface Route<
  P extends string = string,
  I extends Schema | null = Schema | null,
  O extends Schema | null = Schema | null,
  A extends Auth = Auth,
> {
  method: Method;
  path: P;
  auth: A;
  limit: Limit | null;
  /** What it takes besides the names in the path: the query for GET and DELETE, else a JSON body. */
  in: I;
  /** What it answers; null for nothing (204). */
  out: O;
  /** Its body is a piece of a file, as it is. */
  bytes?: true;
}

/** Signed in people only, and a change counts as `write`, unless it says otherwise. */
export function route<
  const P extends string,
  I extends Schema | null = null,
  O extends Schema | null = null,
  const A extends Auth = 'user',
>(method: Method, path: P, shape: { auth?: A; limit?: Limit; in?: I; out?: O } = {}): Route<P, I, O, A> {
  return {
    method,
    path,
    auth: shape.auth ?? ('user' as A),
    limit: shape.limit ?? (method === 'GET' ? null : 'write'),
    in: (shape.in ?? null) as I,
    out: (shape.out ?? null) as O,
  };
}

/** One that takes a piece of a file. */
export const pieceRoute = <const P extends string>(method: 'PUT', path: P) => ({
  ...route(method, path),
  bytes: true as const,
});

/** `/api/rooms/:id/people/:name` takes `{ id, name }`. */
export type PathParams<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? { [K in Name]: string } & PathParams<Rest>
  : P extends `${string}:${infer Name}`
    ? { [K in Name]: string }
    : unknown;

export type RouteInput<R> =
  R extends Route<infer P, infer I> ? PathParams<P> & (I extends Schema ? z.input<I> : unknown) : never;
/** The same after the server has checked it. */
export type RouteChecked<R> =
  R extends Route<infer P, infer I> ? PathParams<P> & (I extends Schema ? z.output<I> : unknown) : never;
export type RouteOutput<R> =
  R extends Route<infer _P, infer _I, infer O> ? (O extends Schema ? z.output<O> : undefined) : never;

export const pathNames = (path: string): string[] => [...path.matchAll(/:(\w+)/g)].map((m) => m[1] ?? '');
