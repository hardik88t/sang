import { CLOSE, ERROR_STATUS, type ErrorBody, type ErrorCode } from '@sang/protocol';
import type { Said } from '@sang/words';
import { DrizzleQueryError } from 'drizzle-orm';

/** Something the person can be told. Anything else that is thrown is a bug, and they get "broken". */
export class Refused extends Error {
  declare message: Said;
  readonly code: ErrorCode;
  readonly more: { field?: string; wait?: number };

  constructor(code: ErrorCode, text: Said, more: { field?: string; wait?: number } = {}) {
    super(text);
    this.code = code;
    this.more = more;
  }
}

export const refuse = (code: ErrorCode, text: Said, more?: { field?: string; wait?: number }): never => {
  throw new Refused(code, text, more);
};

/** Never says whether it isn't there or isn't for you. */
export const gone = (what: 'room' | 'playlist' | 'video'): never =>
  refuse('gone', `This ${what} isn’t there, or isn’t shared with you`);

/** What went wrong and where in the code: never an address, a body, or what somebody typed. */
export function forLog(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  // A failed query repeats itself with its values: password hashes, names, links. The database's own words don't.
  const said = error instanceof DrizzleQueryError ? (error.cause?.message ?? 'The query failed') : error.message;
  const lines = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line));
  return [`${error.name}: ${said}`, ...lines].join('\n');
}

export function errorResponse(error: unknown, where: string): Response {
  let body: ErrorBody['error'];
  if (error instanceof Refused) body = { code: error.code, text: error.message, ...error.more };
  else {
    const id = crypto.randomUUID().slice(0, 8);
    console.error(JSON.stringify({ id, where, error: forLog(error) }));
    body = { code: 'broken', text: `Something went wrong on our side (${id})` satisfies Said, id };
  }
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (body.wait) headers.set('retry-after', String(Math.ceil(body.wait)));
  return Response.json({ error: body } satisfies ErrorBody, { status: ERROR_STATUS[body.code], headers });
}

const CLOSES: Partial<Record<ErrorCode, number>> = { gone: CLOSE.gone, signed_out: CLOSE.signedOut };

/**
 * The same for a socket. A page can't read why it wasn't let in, only the number a connection closes with, so
 * someone who can't come in is let in for that long. Without it the page would take it for a lost connection.
 */
export function socketRefusal(error: unknown, where: string): Response {
  const code = error instanceof Refused ? CLOSES[error.code] : undefined;
  if (code === undefined) return errorResponse(error, where);
  const { 0: page, 1: ours } = new WebSocketPair();
  ours.accept();
  ours.close(code);
  return new Response(null, { status: 101, webSocket: page });
}
