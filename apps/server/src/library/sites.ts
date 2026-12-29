import {
  driveFile,
  type FilmKind,
  type Google,
  type LinkFilm,
  linkFilm,
  looksLikeStream,
  nameOfLink,
  Problem,
  type ProblemKind,
  playableLink,
  youTubeTitle,
} from '@sang/library';
import type { ErrorCode } from '@sang/protocol';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';

/** A video as its own site describes it. */
export interface FoundVideo {
  kind: FilmKind | 'zip';
  ref: string;
  title: string;
  info: VideoInfo;
}

export const googleOf = (env: Env, request: Request): Google => ({
  fetch: (url, init) => fetch(url, init),
  key: env.DRIVE_KEY || null,
  referer: `${new URL(request.url).origin}/`,
});

/** Asks a film's site about it. Throws a Problem that says what's wrong in words. */
export async function lookUp(kind: FilmKind, ref: string, google: Google): Promise<FoundVideo> {
  const askedAt = Date.now();
  if (kind === 'drive') {
    const { title, size, version, file, type, seconds } = await driveFile(ref, google);
    return {
      kind,
      ref,
      title,
      info: { size, version, file, type, askedAt, ...(seconds ? { duration: seconds } : {}) },
    };
  }
  if (kind === 'youtube') return { kind, ref, title: await youTubeTitle(ref, google.fetch), info: { askedAt } };
  return ofLink(ref, await linkFilm(ref, google.fetch));
}

export const ofLink = (ref: string, { title, size, print, format }: LinkFilm): FoundVideo => ({
  kind: 'link',
  ref,
  title,
  info: {
    askedAt: Date.now(),
    ...(size ? { size } : {}),
    ...(print ? { version: print } : {}),
    ...(format ? { format } : {}),
  },
});

/** A link their browser may open though Sang was turned away: some sites do that to servers. */
export function unseen(ref: string): FoundVideo {
  const link = playableLink(ref);
  return { kind: 'link', ref, title: nameOfLink(link), info: looksLikeStream(link) ? { format: 'hls' } : {} };
}

const CODES: Record<ProblemKind, ErrorCode> = {
  gone: 'gone',
  busy: 'unreachable',
  refused: 'unreachable',
  off: 'off',
  wrong: 'bad_input',
};
/** A site's problem as the answer to a request. Anything else is thrown on as it is. */
export function tell(error: unknown): never {
  if (error instanceof Problem) refuse(CODES[error.kind], error.message);
  throw error;
}
