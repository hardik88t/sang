// A site that films come from. It breaks when a test asks it to.
import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { Site } from './internet.ts';
import { OPEN_TO_ALL, type Range, rangeOf, serve } from './serve.ts';

export type Trouble =
  /** The site takes the request and never answers. */
  | { kind: 'silent' }
  /** It sends this many bytes and then nothing more, with the connection open. */
  | { kind: 'stops'; after: number }
  /** It sends this many bytes and hangs up. */
  | { kind: 'breaks'; after: number }
  | { kind: 'refuses'; status: number }
  /** It lets a player in, but no page read what it sends, as many sites do. */
  | { kind: 'shut' }
  /** It ignores the range and sends the whole file from the start, as some sites do. */
  | { kind: 'whole' };

export interface Asked extends Range {
  path: string;
  /** A browser asks, and not Sang's own server. */
  page: boolean;
}

export class FilmSite {
  /** Every request for a film, oldest first. */
  readonly asked: Asked[] = [];
  /** What goes wrong with a request. Asked for each one, so a test can break the third only. */
  trouble: (asked: Asked) => Trouble | undefined = () => undefined;
  readonly host: string;
  readonly #files = new Map<string, { file: string; type: string }>();

  constructor(host: string) {
    this.host = host;
  }

  /** As at the start of a test: nothing goes wrong, and nobody has asked for anything. */
  reset(): void {
    this.trouble = () => undefined;
    this.asked.length = 0;
  }

  /** Puts a file on the site and gives its address. */
  add(name: string, file: string, type = 'video/mp4'): string {
    this.#files.set(`/${name}`, { file, type });
    return `https://${this.host}/${name}`;
  }

  readonly answer: Site = (request) => {
    const path = new URL(request.url).pathname;
    const found = this.#files.get(path);
    if (!found) return new Response('Not here', { status: 404, headers: OPEN_TO_ALL });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: OPEN_TO_ALL });
    const page = Boolean(request.headers.get('user-agent')?.startsWith('Mozilla/'));
    const asked = { path, page, ...(rangeOf(request) ?? { from: 0, to: null }) };
    this.asked.push(asked);
    const trouble = this.trouble(asked);
    switch (trouble?.kind) {
      case 'silent':
        return new Promise(() => {});
      case 'refuses':
        return new Response('No', { status: trouble.status, headers: OPEN_TO_ALL });
      case 'shut': {
        const answer = serve(request, found.file, found.type);
        for (const name of Object.keys(OPEN_TO_ALL)) answer.headers.delete(name);
        return answer;
      }
      case 'stops':
      case 'breaks':
        return serve(request, found.file, found.type, {
          read: (from, to) => Readable.toWeb(Readable.from(some(found.file, from, to, trouble))),
        });
      default:
        return serve(request, found.file, found.type, { whole: trouble?.kind === 'whole' });
    }
  };
}

async function* some(file: string, from: number, to: number, trouble: { kind: 'stops' | 'breaks'; after: number }) {
  const last = Math.min(to, from + trouble.after - 1);
  if (last >= from) yield* fs.createReadStream(file, { start: from, end: last });
  if (last === to) return;
  if (trouble.kind === 'breaks') throw new Error('The site hung up');
  await new Promise(() => {});
}
