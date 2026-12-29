import { ERROR_STATUS, type ErrorBody, type ErrorCode } from '@sang/protocol';

/** Something the person can be told. Anything else that is thrown is a bug, and they get "broken". */
export class Refused extends Error {
  readonly code: ErrorCode;
  readonly more: { field?: string; wait?: number };

  constructor(code: ErrorCode, text: string, more: { field?: string; wait?: number } = {}) {
    super(text);
    this.code = code;
    this.more = more;
  }
}

export const refuse = (code: ErrorCode, text: string, more?: { field?: string; wait?: number }): never => {
  throw new Refused(code, text, more);
};

/** Never says whether it isn't there or isn't for you. */
export const gone = (what: string): never => refuse('gone', `This ${what} isn't there, or isn't shared with you`);

export function errorResponse(error: unknown, where: string): Response {
  let body: ErrorBody['error'];
  if (error instanceof Refused) body = { code: error.code, text: error.message, ...error.more };
  else {
    const id = crypto.randomUUID().slice(0, 8);
    // The route's pattern and the stack, never the address, the body or a name.
    console.error(
      JSON.stringify({ id, where, error: error instanceof Error ? (error.stack ?? error.message) : String(error) }),
    );
    body = { code: 'broken', text: `Something went wrong on our side (${id})`, id };
  }
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (body.wait) headers.set('retry-after', String(Math.ceil(body.wait)));
  return Response.json({ error: body } satisfies ErrorBody, { status: ERROR_STATUS[body.code], headers });
}
