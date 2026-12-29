import { refuse } from './errors.ts';

const MOST_BODY = 64 * 1024;

/**
 * A change or a socket must come from our own page. Browsers always say where a request comes
 * from, so one that says nothing isn't a browser with somebody's cookie.
 */
export function mustBeOurPage(request: Request) {
  const origin = request.headers.get('origin');
  const ours =
    origin === null ? request.headers.get('sec-fetch-site') === 'same-origin' : origin === new URL(request.url).origin;
  if (!ours) refuse('not_allowed', 'This has to come from Sang itself');
}

export async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.startsWith('application/json')) refuse('bad_input', 'Send JSON');
  if (Number(request.headers.get('content-length') ?? 0) > MOST_BODY) refuse('too_big', 'That is too much at once');
  const text = await textUpTo(request, MOST_BODY);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return refuse('bad_input', 'That is not JSON');
  }
}

const wrongPiece = () => refuse('bad_input', 'That piece of the file came in the wrong size. Try again');

/** A piece of a file that has to be `size` bytes, no more and no less. */
export async function readPiece(request: Request, size: number): Promise<Uint8Array> {
  if (Number(request.headers.get('content-length') ?? size) !== size || !request.body) return wrongPiece();
  const piece = new Uint8Array(size);
  let at = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    if (at + chunk.byteLength > size) return wrongPiece();
    piece.set(chunk, at);
    at += chunk.byteLength;
  }
  return at === size ? piece : wrongPiece();
}

/** The same, handed on as it comes: many at once would fill the server's memory. */
export async function passPiece(
  request: Request,
  size: number,
  to: (piece: ReadableStream<Uint8Array>) => Promise<unknown>,
): Promise<void> {
  const said = request.headers.get('content-length');
  if ((said !== null && Number(said) !== size) || !request.body) return wrongPiece();
  try {
    await to(request.body.pipeThrough(new FixedLengthStream(size)));
  } catch (error) {
    // A browser says how long it is, and then it is that long.
    if (said === null) wrongPiece();
    throw error;
  }
}

async function textUpTo(request: Request, most: number): Promise<string> {
  if (!request.body) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > most) refuse('too_big', 'That is too much at once');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}
