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

/** A piece of a file that has to be `size` bytes, no more and no less. */
export async function readPiece(request: Request, size: number): Promise<Uint8Array> {
  const wrong = () => refuse('bad_input', 'That piece of the file came in the wrong size. Try again');
  if (Number(request.headers.get('content-length') ?? size) !== size || !request.body) return wrong();
  const piece = new Uint8Array(size);
  let at = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    if (at + chunk.byteLength > size) return wrong();
    piece.set(chunk, at);
    at += chunk.byteLength;
  }
  return at === size ? piece : wrong();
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
