import { driveAddress, languageIn, pageOf } from '@sang/library';
import type { Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import { readSigned, sign } from '../core/sign.ts';
import { captionsOf, type Extra, sendExtra } from '../kept/extras.ts';
import { keptFile, readKept, sendKept, sendObjects } from '../kept/files.ts';
import { type SoundRow, soundFile, soundsFor } from '../library/sounds.ts';
import { versionOf } from './mime.ts';
import type { OpenFilm } from './open.ts';
import { sendZipped, zipRow } from './zipped.ts';

/** What signed addresses are for, and how long they last. Longer than a film, shorter than a day. */
const MEDIA = 'media';
const ADDRESS_SECONDS = 6 * 3600;

/** Nobody asks for another address of a sound track while it plays, so this one is for the whole day. */
const SOUND_SECONDS = 24 * 3600;

/** An address works without a cookie, so it says itself whose it is, and ends with what let them see the film. */
interface MediaToken {
  key: string;
  version: string;
  /** Signed out, on that device or everywhere: it's over. */
  session: string;
  /** Who may see the film by themselves: the person it's for, or whoever brought it to their room. */
  by: Pick<Viewer, 'id' | 'role'>;
  /** Not the film itself, but this of what came with it. */
  extra?: Extra;
  /** Not the film either, but this sound track that somebody brought to it. */
  sound?: string;
}

/** Who asks, and from where. */
export interface Asker {
  session: string | null;
  request: Request;
}

/**
 * Where a film's bytes are. One that Sang keeps comes from its own storage, whatever became of its link. Else Google
 * sends a Drive film itself, with a key that only works on Sang's pages, and a film in a zip comes through Sang.
 */
export async function addressOf(
  env: Env,
  film: OpenFilm,
  { session, request }: Asker,
): Promise<{ url: string; expires: number | null }> {
  const { kind, ref, kept } = film;
  if (!kept && kind === 'drive') {
    if (!env.DRIVE_KEY) refuse('off', 'Drive links aren’t set up on this Sang (it needs a Drive API key).');
    return { url: driveAddress(ref, env.DRIVE_KEY ?? ''), expires: null };
  }
  if (!kept && kind !== 'zip') return { url: pageOf(kind, ref) ?? '', expires: null };
  return { url: await signed(env, film, { session, request }), expires: Date.now() + ADDRESS_SECONDS * 1000 };
}

async function signed(
  env: Env,
  film: OpenFilm,
  { session, request }: Asker,
  part: Pick<MediaToken, 'extra' | 'sound'> = {},
): Promise<string> {
  const { key, by } = film;
  const says: MediaToken = { key, version: versionOf(film), session: session ?? '', by, ...part };
  const { origin } = new URL(request.url);
  if (part.sound === undefined && part.extra === undefined)
    return `${origin}/media/${await sign(env, MEDIA, says, ADDRESS_SECONDS)}`;
  // What a device keeps with a film has a name that stays, so it's not fetched again for being signed again.
  const name = part.sound ?? `${key}-${says.version}-${part.extra}`;
  const token = await sign(env, MEDIA, says, part.sound ? SOUND_SECONDS : ADDRESS_SECONDS);
  return `${origin}/media/${encodeURIComponent(name)}?t=${token}`;
}

/** The sound tracks people brought to a film, as far as these may hear them: who asks, and who put it on. */
export async function soundsOf(env: Env, db: Db, film: OpenFilm, who: readonly OpenFilm['by'][], asker: Asker) {
  const found = new Map<string, Omit<SoundRow, 'by'> & Pick<OpenFilm, 'by'>>();
  for (const [i, rows] of (
    await batch(
      db,
      who.map((by) => soundsFor(by, film.key)),
    )
  ).entries())
    for (const row of rows) {
      const by = who[i];
      if (by && !found.has(row.id)) found.set(row.id, { ...row, by });
    }
  return Promise.all(
    [...found.values()].map(async ({ id, label, by }) => ({
      id,
      label,
      language: languageIn(label),
      url: await signed(env, { ...film, by }, asker, { sound: id }),
    })),
  );
}

/** What came with a film that Sang keeps, at addresses like the film's own. */
export async function extrasOf(env: Env, film: OpenFilm, asker: Asker) {
  const kept = readKept(film.kept);
  if (!kept) return { poster: null, captions: [], chapters: [] };
  const address = (extra: Extra) => signed(env, film, asker, { extra });
  return {
    poster: kept.poster && (await address('poster')),
    captions: await captionsOf(kept, address),
    chapters: kept.chapters ?? [],
  };
}

/** Never says which of the reasons it was. */
const ended = () =>
  new Response('This address has ended. Open the film again', {
    status: 410,
    headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
  });

/** Answers a signed address, as long as what it was signed for still holds. */
export async function sendMedia(
  env: Env,
  db: Db,
  token: string,
  request: Request,
  later: (work: Promise<unknown>) => void,
): Promise<Response> {
  const says = await readSigned<MediaToken>(env, MEDIA, token);
  if (!says) return ended();
  const { key, version, session, by, extra, sound } = says;
  const [[holds], [zip], own] = await batch(db, [
    read<{
      holds: number;
      info: string;
      kept: string | null;
    }>(sql`SELECT EXISTS (SELECT 1 FROM sessions WHERE id = ${session} AND expires_at > ${Date.now()})
        AND EXISTS (SELECT 1 FROM users WHERE id = ${by.id} AND role = ${by.role}) AND ${openVideo(by)} AS holds, v.info, ${keptFile} AS kept
      FROM videos v LEFT JOIN kept c ON c.id = v.kept_id WHERE v.id = ${key}`),
    zipRow(key),
    soundFile(by, key, sound ?? ''),
  ]);
  if (!holds?.holds) return ended();
  // It's the same whatever becomes of the film's own file.
  if (sound) return own && env.FILMS ? sendObjects(env.FILMS, own, request, later) : ended();
  if (versionOf(holds) !== version) return ended();
  const kept = readKept(holds.kept);
  if (extra !== undefined) return (kept && env.FILMS && (await sendExtra(env.FILMS, kept, extra))) || ended();
  if (kept && env.FILMS) return sendKept(env.FILMS, db, kept, request, later);
  return zip ? sendZipped(db, key, zip, request, later) : ended();
}
