import { WorkerEntrypoint } from 'cloudflare:workers';
import { CHUNK, mayReach, type Reach } from '@sang/film-jobs';
import type { Env } from '../core/env.ts';

/** Nothing the converter writes is bigger: a film goes in as a row of objects. */
const MOST = 2 * CHUNK;

const said = (status: number) => new Response(null, { status });

/**
 * The bucket as the converter sees it, and all it can reach at all: the files of the one job it works for, which stand in
 * `props`. A film is made by whoever sends the link, so what comes out of ffmpeg is trusted with nothing more.
 */
export class ConverterBucket extends WorkerEntrypoint<Env, Reach> {
  override async fetch(request: Request): Promise<Response> {
    const { FILMS } = this.env;
    const key = decodeURIComponent(new URL(request.url).pathname.slice(1));
    if (!FILMS || !mayReach(this.ctx.props, request.method, key)) return said(403);
    switch (request.method) {
      case 'GET': {
        const object = await FILMS.get(key);
        return object ? new Response(object.body, { headers: { 'content-length': `${object.size}` } }) : said(404);
      }
      case 'PUT': {
        const length = Number(request.headers.get('content-length') ?? Number.NaN);
        if (!(length <= MOST)) return said(413);
        await FILMS.put(key, length ? request.body : new Uint8Array());
        return said(204);
      }
      case 'DELETE':
        await FILMS.delete(key);
        return said(204);
      default:
        return said(405);
    }
  }
}
