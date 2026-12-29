import { IsZip, inTurns, type Pasted, Problem, readLink, tidy } from '@sang/library';
import type { RouteChecked, RouteOutput, routes, Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { batch, change, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { refuse } from '../core/errors.ts';
import type { Context } from '../core/implement.ts';
import { lookAndHold } from '../kept/hold.ts';
import { videosByKey } from './lists.ts';
import { listPlaylists, makePlaylist, ownList } from './playlists.ts';
import { inList } from './rows.ts';
import { type FoundVideo, googleOf, lookUp, unseen } from './sites.ts';
import { openSource } from './sources.ts';
import { keep, putIn, rename, saveAndName } from './videos.ts';

type Add = typeof routes.library.add;
type Asked = RouteChecked<Add>;
type Answer = RouteOutput<Add>;

const NOT_A_LINK = 'Paste a Google Drive, YouTube, zip or video link';
const NOT_INSIDE =
  'A Drive folder, a YouTube playlist or a zip is a playlist of its own: add it without choosing a playlist';
const AT_ONCE = 6;

type Read = { video: FoundVideo } | { playlist: string } | { problem: Answer['problems'][number] };

/** Everything someone pasted: each link is asked about, then it's all written down together. */
export async function addLinks({ env, db, viewer, input, request }: Context<Add>): Promise<Answer> {
  const list = input.playlist ? (await ownList(db, viewer, input.playlist)).row : null;
  const google = googleOf(env, request);
  const title = input.links.length === 1 ? tidy(input.title ?? '', 120) : '';

  const film = async (pasted: Pasted & { is: 'film' }): Promise<FoundVideo> => {
    try {
      // One that opens only once isn't asked twice. Of many at a time none is held.
      const mayHold = env.FILMS && pasted.kind === 'link' && input.links.length === 1;
      return mayHold ? await lookAndHold(env, pasted.ref) : await lookUp(pasted.kind, pasted.ref, google);
    } catch (error) {
      if (input.anyway && pasted.kind === 'link' && error instanceof Problem && error.maybe) return unseen(pasted.ref);
      throw error;
    }
  };
  const read = async (link: string): Promise<Read> => {
    const pasted = readLink(link);
    try {
      if (!pasted) throw new Problem('wrong', NOT_A_LINK);
      if (pasted.is === 'film') {
        try {
          return { video: await film(pasted) };
        } catch (error) {
          if (!(error instanceof IsZip)) throw error;
        }
      }
      if (list) throw new Problem('wrong', NOT_INSIDE);
      const source = pasted.is === 'source' ? pasted : ({ is: 'source', kind: 'zip', ref: pasted.ref } as const);
      return { playlist: await follow(db, viewer, source, google, { ...input, title }) };
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      return { problem: { link, text: error.message, maybe: error.maybe } };
    }
  };
  const all = await inTurns([...new Set(input.links)], AT_ONCE, read);

  const videos = all.flatMap((one) => ('video' in one ? [one.video] : []));
  const followed = new Set(all.flatMap((one) => ('playlist' in one ? [one.playlist] : [])));
  const keys = [...new Set(await saveAndName(db, videos))];
  const counted = list
    ? await putInList(db, viewer, list, keys, title)
    : await putLoose(db, viewer, keys, input, title);
  return {
    videos: await videosByKey(db, viewer, keys),
    held: (videos[0]?.info.held && keys[0]) ?? null,
    playlists: followed.size ? (await listPlaylists(db, viewer, [])).filter((one) => followed.has(one.id)) : [],
    ...counted,
    problems: all.flatMap((one) => ('problem' in one ? [one.problem] : [])),
  };
}

async function putLoose(db: Db, viewer: Viewer, keys: string[], input: Asked, title: string) {
  if (!keys.length) return { added: 0, left: 0 };
  const have = sql`SELECT count(*) AS n FROM items WHERE owner_id = ${viewer.id} AND video_id IN ${inList(keys)}`;
  const { visibility } = input;
  const [before, , after] = await batch(db, [
    read<{ n: number }>(have),
    change(keep(viewer.id, keys, { ...(title ? { title } : {}), ...(visibility ? { visibility } : {}) })),
    read<{ n: number }>(have),
  ]);
  const now = after[0]?.n ?? 0;
  if (!now) refuse('full', 'That’s a lot of videos: remove some first');
  return { added: now - (before[0]?.n ?? 0), left: keys.length - now };
}

async function putInList(db: Db, viewer: Viewer, list: { id: string; ownerId: number }, keys: string[], title: string) {
  // Whoever has the link may have the video: that's what makes it theirs, before it goes in the playlist.
  if (keys.length) await db.run(keep(viewer.id, keys));
  const { added, left } = await putIn(db, viewer, list, keys);
  const [key] = keys;
  if (title && key) await db.run(rename(list.ownerId, key, title));
  return { added, left };
}

/** A playlist that follows a folder, a YouTube playlist or a zip. Adding it twice gives the one there is. */
async function follow(
  db: Db,
  viewer: Viewer,
  { kind, ref }: Pasted & { is: 'source' },
  google: ReturnType<typeof googleOf>,
  { title, visibility }: Pick<Asked, 'visibility'> & { title: string },
): Promise<string> {
  const mine = async () =>
    (
      await db.all<{ id: string }>(sql`SELECT p.id FROM playlists p JOIN sources s ON s.id = p.source_id
        WHERE p.owner_id = ${viewer.id} AND s.kind = ${kind} AND s.ref = ${ref}`)
    )[0]?.id;
  const had = await mine();
  if (had) return had;
  const { id, name } = await openSource(db, kind, ref, google);
  try {
    return await makePlaylist(db, viewer, { name: tidy(title || name, 40), visibility, sourceId: id });
  } catch (error) {
    // Two taps on the same button: the first one made it.
    const made = await mine();
    if (made) return made;
    throw error;
  }
}
