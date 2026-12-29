// Handing out a film, or a part of it: what to answer a request with, and then
// the bytes from the row of objects they're in.
import { type File, type Slice, slices } from './file.ts';
import type { Bucket } from './ports.ts';

export interface Asking {
  method: string;
  range: string | null;
  ifRange: string | null;
  ifNoneMatch: string | null;
}

export interface Reply {
  status: 200 | 206 | 304 | 416;
  headers: Record<string, string>;
  from: number;
  to: number;
}

/** `tag` is another one whenever the bytes are: a film's version. */
export function replyFor(asking: Asking, { size, type, tag }: { size: number; type: string; tag: string }): Reply {
  const etag = `"${tag}"`;
  const headers: Record<string, string> = {
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=31536000, immutable',
  };
  const nothing = { from: 0, to: -1 };
  if (asking.ifNoneMatch?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag))
    return { status: 304, headers, ...nothing };
  const all: Reply = { status: 200, headers: { ...headers, 'Content-Length': String(size) }, from: 0, to: size - 1 };
  // Part of another version would be glued to what they have, so then they get all of this one.
  if (!asking.range || (asking.ifRange && asking.ifRange !== etag)) return all;
  const m = /^bytes=(\d*)-(\d*)$/.exec(asking.range.trim());
  if (!m || (!m[1] && !m[2])) return all; // several ranges at once, or not one at all: all of it is a fair answer
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[1] && m[2] && Number(m[2]) < from) return all;
  if (from >= size || (!m[1] && Number(m[2]) === 0))
    return { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` }, ...nothing };
  return {
    status: 206,
    headers: { ...headers, 'Content-Length': String(to - from + 1), 'Content-Range': `bytes ${from}-${to}/${size}` },
    from,
    to,
  };
}

/** Writes bytes `from` to `to` of a film. The next object is asked for while one is read, so there's no gap between them. */
export async function pour(
  bucket: Bucket,
  file: File,
  from: number,
  to: number,
  into: WritableStream<Uint8Array>,
): Promise<void> {
  const rest = slices(file, from, to);
  const get = (s: Slice | undefined) => {
    const got = s && bucket.get(s.key, { range: { offset: s.offset, length: s.length } });
    got?.catch(() => {});
    return got;
  };
  let next = get(rest.shift());
  try {
    while (next) {
      const object = await next;
      next = undefined;
      if (!object) throw new Error('A part of the film is gone');
      next = get(rest.shift());
      await object.body.pipeTo(into, { preventClose: true });
    }
    await into.close();
  } catch (err) {
    // Whoever was reading left, or a part is gone: nobody waits for a body that won't come.
    await next?.then((o) => o?.body.cancel()).catch(() => {});
    await into.abort(err).catch(() => {});
  }
}
