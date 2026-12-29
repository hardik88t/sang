// Serves a file the way film sites do: whole, or the range somebody asks for.
import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';

/** Any page may read it, as with the film sites Sang can play from. */
export const OPEN_TO_ALL = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range, If-Range',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, ETag',
};

export interface Range {
  from: number;
  /** The last byte asked for, or nothing for "to the end". */
  to: number | null;
}

export function rangeOf(request: Request): Range | null {
  const found = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
  return found && { from: Number(found[1]), to: found[2] ? Number(found[2]) : null };
}

type Read = (from: number, to: number) => ReadableStream<Uint8Array>;

export function serve(
  request: Request,
  file: string,
  type: string,
  options: { whole?: boolean; read?: Read } = {},
): Response {
  const size = fs.statSync(file).size;
  const range = options.whole ? null : rangeOf(request);
  const headers = {
    ...OPEN_TO_ALL,
    'Accept-Ranges': 'bytes',
    'Content-Type': type,
    ETag: `"${size}-${file.slice(-20, -4)}"`,
  };
  const from = range?.from ?? 0;
  if (from >= size)
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
  const to = Math.min(range?.to ?? size, size - 1);
  const read = options.read ?? ((start, end) => Readable.toWeb(fs.createReadStream(file, { start, end })));
  return new Response(request.method === 'HEAD' ? null : (read(from, to) as BodyInit), {
    status: range ? 206 : 200,
    headers: {
      ...headers,
      'Content-Length': String(to - from + 1),
      ...(range && { 'Content-Range': `bytes ${from}-${to}/${size}` }),
    },
  });
}
