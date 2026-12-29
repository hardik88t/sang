import { type Reply, replyFor } from '@sang/film-jobs';

const HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'content-range, content-length, etag, accept-ranges',
  'referrer-policy': 'no-referrer',
};

/** What of a film a request gets. */
export function replyTo({ method, headers }: Request, film: { size: number; type: string; tag: string }): Reply {
  return replyFor(
    {
      method,
      range: headers.get('range'),
      ifRange: headers.get('if-range'),
      ifNoneMatch: headers.get('if-none-match'),
    },
    film,
  );
}
export const hasBody = ({ method }: Request, { status }: Reply) =>
  method !== 'HEAD' && (status === 200 || status === 206);

export const answerWith = ({ status, headers }: Reply, body: ReadableStream<Uint8Array> | null) =>
  new Response(body, { status, headers: { ...headers, ...HEADERS } });
