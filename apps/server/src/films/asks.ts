import { thumbOf } from '@sang/library';
import type { Asks, OpenedFilm } from '@sang/protocol';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { filmOf } from './open.ts';

const NOT_HERE = 'That film isn’t there any more, or it isn’t shared with you';

/** May this account put this film on here, and what is it? Answered from what Sang knows, so a room never waits for a site. */
export async function openForRoom(env: Env, { key, account }: Asks['film.open']['in']): Promise<OpenedFilm> {
  const film = await filmOf(database(env), account, key);
  if (!film) return { ok: false, text: NOT_HERE };
  const info = JSON.parse(film.info) as VideoInfo;
  const thumb = thumbOf(film.kind, film.ref);
  return {
    ok: true,
    key,
    title: film.title,
    kind: film.kind === 'youtube' ? 'youtube' : 'film',
    ...(info.version ? { version: info.version } : {}),
    ...(info.duration ? { length: info.duration } : {}),
    ...(thumb ? { thumb } : {}),
  };
}
