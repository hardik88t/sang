import { Fail } from '@sang/film-jobs';
import { Problem, problemOf } from '@sang/library';
import { tell } from '../library/sites.ts';
import { answerWith, hasBody, replyTo } from './reply.ts';

/** A film whose bytes come through Sang. They pass without being looked at or kept. */
export interface Passing {
  size: number;
  type: string;
  /** Changes when the file does. */
  tag: string;
  /** It can only be read from its start, so there is no jumping in it. */
  fromStart?: boolean;
  /** Its bytes from `from` to `to` (included), or to the end. */
  bytes(from: number, to: number | null, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
}

/** The film, or the part of it that was asked for. */
export async function passOn(film: Passing, request: Request): Promise<Response> {
  const { fromStart, bytes } = film;
  const reply = replyTo(request, film, fromStart);
  const answer = (body: ReadableStream<Uint8Array> | null) =>
    answerWith(reply, body, fromStart ? { 'Accept-Ranges': 'none' } : {});
  if (!hasBody(request, reply)) return answer(null);
  try {
    return answer(await (fromStart ? bytes(0, null, request.signal) : bytes(reply.from, reply.to, request.signal)));
  } catch (error) {
    const problem = problemOf(error);
    if (problem instanceof Problem) return tell(problem);
    throw error instanceof Fail ? new Error(error.code) : error;
  }
}
