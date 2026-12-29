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
  /** Its bytes from `from` to `to` (included). */
  bytes(from: number, to: number, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
}

/** The film, or the part of it that was asked for. */
export async function passOn(film: Passing, request: Request): Promise<Response> {
  const reply = replyTo(request, film);
  if (!hasBody(request, reply)) return answerWith(reply, null);
  try {
    return answerWith(reply, await film.bytes(reply.from, reply.to, request.signal));
  } catch (error) {
    const problem = problemOf(error);
    if (problem instanceof Problem) return tell(problem);
    throw error instanceof Fail ? new Error(error.code) : error;
  }
}
