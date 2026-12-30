import { countOf, evenly, keyOf } from '@sang/film-jobs';
import { randomId } from '@sang/kit';
import { SOUND_KINDS, soundName, soundType } from '@sang/library';
import { MOST_SOUND, type RouteChecked, type RouteOutput, type routes, type Viewer } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, change, read } from '../core/batch.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { gone, refuse } from '../core/errors.ts';
import { passPiece, readPiece } from '../core/request.ts';
import { fits, isTrusted, makeWay } from '../kept/space.ts';
import { keep } from './videos.ts';

// Sound people bring to a film themselves. It comes in pieces, each an object of its own, so an upload of any size gets
// through and shows how far it is. It lies beside the films Sang keeps, and in the same space.

type Routes = typeof routes.sounds;
/**
 * At most: for one video of someone's, for all of theirs together, and for everybody's. They never go by themselves
 * as films do, so without the last one they could take the films' space for good.
 */
export const MOST = { video: 20, each: 2e9, all: 10e9 };
const PIECE = 4 * 1024 * 1024;
/** One whose page went away while it was coming goes after this. */
const SILENT_MS = 30 * 60_000;

const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB` as const;
const nowhere = () => refuse('off', 'This Sang has nowhere to keep sound tracks');
const lost = () => refuse('gone', 'That sound track isn’t there any more');
const fileOf = ({ id, bytes, piece }: { id: string; bytes: number; piece: number }) =>
  evenly(`sounds/${id}`, bytes, piece);

export interface SoundRow {
  id: string;
  label: string;
  bytes: number;
  by: string;
  mine: number;
}
/**
 * Their own as long as they may see the video, whoever shows it to them: a film in a friend's zip isn't theirs to give,
 * so asking who gives it would leave out their own. Others' only thanks to those others.
 */
const mayHear = (who: Pick<Viewer, 'id' | 'role'>): SQL =>
  sql`CASE WHEN i.owner_id = ${who.id} THEN ${openVideo(who)} ELSE ${openVideo(who, undefined, sql`i.owner_id`)} END`;

/**
 * The sounds of a video that `who` may hear: their own, and those of everyone who shares the video with them.
 * `own`: only the first, for a room they put the video on in. What others share with them isn't theirs to pass on.
 */
export const soundsFor = (who: Pick<Viewer, 'id' | 'role'>, key: string, own = false) =>
  read<SoundRow>(sql`SELECT s.id, s.label, s.bytes, u.username AS "by", i.owner_id = ${who.id} AS mine
    FROM videos v JOIN items i ON i.video_id = v.id JOIN sounds s ON s.item_id = i.id JOIN users u ON u.id = i.owner_id
    WHERE v.id = ${key} AND s.ready AND ${mayHear(who)}
      ${own ? sql`AND i.owner_id = ${who.id}` : sql``}
    ORDER BY mine DESC, s.heard_at LIMIT 50`);

/** One of them, for the player: still there, and still for `who` to hear. */
export const soundFile = (who: Pick<Viewer, 'id' | 'role'>, key: string, id: string) => ({
  sql: sql`SELECT s.id, s.type, s.bytes, s.piece FROM sounds s JOIN items i ON i.id = s.item_id
    JOIN videos v ON v.id = i.video_id
    WHERE s.id = ${id} AND v.id = ${key} AND s.ready AND ${mayHear(who)}`,
  result: ({ results: [row] }: D1Result) => {
    if (!row) return null;
    const sound = row as { id: string; type: string; bytes: number; piece: number };
    return { file: fileOf(sound), size: sound.bytes, type: sound.type, tag: sound.id };
  },
});

/** What decides whether somebody may add one to a video. */
async function standing(db: Db, me: Viewer, key: string) {
  const [row] = await db.all<{ open: number; theirs: number; trusted: number }>(sql`SELECT ${openVideo(me)} AS open,
      EXISTS (SELECT 1 FROM items WHERE owner_id = u.id AND video_id = v.id)
      OR EXISTS (SELECT 1 FROM source_videos sv JOIN playlists p ON p.source_id = sv.source_id
        WHERE sv.video_id = v.id AND p.owner_id = u.id) AS theirs, ${isTrusted} AS trusted
    FROM videos v JOIN users u ON u.id = ${me.id} WHERE v.id = ${key}`);
  if (!row?.open) return gone('video');
  return { theirs: Boolean(row.theirs), trusted: Boolean(row.trusted) };
}

export async function lookAtSounds(env: Env, me: Viewer, key: string): Promise<RouteOutput<Routes['get']>> {
  const db = database(env);
  const { theirs } = await standing(db, me, key);
  const [rows] = await batch(db, [soundsFor(me, key)]);
  return {
    sounds: rows.map(({ id, label, bytes, by, mine }) => ({ id, label, bytes, by: mine ? null : by })),
    add: !env.FILMS ? 'off' : theirs ? 'yes' : 'no',
  };
}

const ofTheirs = (me: Viewer, key?: string): SQL =>
  sql`(SELECT id FROM items WHERE owner_id = ${me.id} ${key === undefined ? sql`` : sql`AND video_id = ${key}`})`;

/** Takes the space for a file, before any of it is sent. */
export async function addSound(env: Env, me: Viewer, { key, name, size }: RouteChecked<Routes['add']>) {
  const db = database(env);
  const { theirs, trusted } = await standing(db, me, key);
  if (!env.FILMS) return nowhere();
  if (!theirs) refuse('not_allowed', 'Put the video in your Library first');
  if (size > MOST_SOUND)
    refuse(
      'too_big',
      `A sound track can be ${megabytes(MOST_SOUND)} at most. An m4a or mp3 is much smaller than a wav`,
    );

  const id = randomId(16);
  const many = sql`(SELECT count(*) FROM sounds WHERE item_id IN ${ofTheirs(me, key)})`;
  const theirAll = sql`(SELECT COALESCE(SUM(bytes), 0) FROM sounds WHERE item_id IN ${ofTheirs(me)})`;
  const all = sql`(SELECT COALESCE(SUM(bytes), 0) FROM sounds)`;
  // All of it is asked in the statement that takes the space, so two at once never get the same.
  const take = async () => {
    const [, , [now]] = await batch(db, [
      // One that's only in a folder they follow has to be in their Library to have anything of its own.
      change(keep(me.id, [key])),
      change(sql`INSERT INTO sounds (id, item_id, label, bytes, piece, heard_at)
        SELECT ${id}, i.id, ${soundName(name)}, ${size}, ${PIECE}, ${Date.now()}
        FROM items i WHERE i.id IN ${ofTheirs(me, key)} AND ${many} < ${MOST.video}
          AND ${theirAll} + ${size} <= ${MOST.each} AND ${all} + ${size} <= ${MOST.all} AND ${fits(size, trusted)}`),
      read<{
        took: number;
        many: number;
        theirs: number;
        all: number;
      }>(sql`SELECT EXISTS (SELECT 1 FROM sounds WHERE id = ${id}) AS took,
        ${many} AS many, ${theirAll} AS theirs, ${all} AS "all"`),
    ]);
    if (now?.took) return true;
    if ((now?.many ?? 0) >= MOST.video) refuse('full', `A video can have ${MOST.video} sound tracks. Remove one first`);
    if ((now?.theirs ?? 0) + size > MOST.each)
      refuse('full', `Your sound tracks take ${megabytes(now?.theirs ?? 0)}, and ${megabytes(MOST.each)} is the most`);
    if ((now?.all ?? 0) + size > MOST.all)
      refuse('full', 'All the space for sound tracks is taken. Remove some you don’t need, or ask the others to');
    return false;
  };
  if (!(await take()) && !((await makeWay(env, size, trusted)) && (await take())))
    refuse('full', 'Sang’s storage is full. Ask the admin to make some room');
  return { id, piece: PIECE };
}

/** One of theirs that is still coming. */
async function coming(db: Db, me: Viewer, id: string) {
  const [row] = await db.all<{ id: string; bytes: number; piece: number; type: string | null }>(sql`
    SELECT id, bytes, piece, type FROM sounds WHERE id = ${id} AND NOT ready AND item_id IN ${ofTheirs(me)}`);
  return row ?? lost();
}

export async function takePiece(env: Env, me: Viewer, { id, n }: { id: string; n: string }, request: Request) {
  const bucket = env.FILMS;
  if (!bucket) return nowhere();
  const db = database(env);
  const sound = await coming(db, me, id);
  const file = fileOf(sound);
  const at = Number(n);
  if (!/^\d{1,4}$/.test(n) || at >= countOf(file)) return refuse('bad_input', 'That file has no such piece');
  const size = Math.min(sound.piece, sound.bytes - at * sound.piece);
  const name = keyOf(file.base, at);
  let type: string | null = null;
  if (at === 0) {
    const piece = await readPiece(request, size);
    type = soundType(piece);
    if (!type) {
      await removeSound(db, me, id);
      refuse('bad_input', `That isn’t a sound file Sang can play. Use ${SOUND_KINDS}`);
    }
    await bucket.put(name, piece);
  } else await passPiece(request, size, (piece) => bucket.put(name, piece));
  const { meta } = await db.run(
    sql`UPDATE sounds SET heard_at = ${Date.now()}, type = COALESCE(${type}, type) WHERE id = ${id}`,
  );
  // It was removed while this piece was on its way, and what was there of it is erased already.
  if (!meta.changes) {
    await bucket.delete(name);
    lost();
  }
}

/** From here on it can be heard, if every piece is there. */
export async function finishSound(env: Env, me: Viewer, id: string) {
  if (!env.FILMS) return nowhere();
  const db = database(env);
  const sound = await coming(db, me, id);
  const file = fileOf(sound);
  const { objects } = await env.FILMS.list({ prefix: `${file.base}/` });
  const there = objects.reduce((all, { size }) => all + size, 0);
  if (!sound.type || objects.length !== countOf(file) || there !== file.size)
    refuse('bad_input', 'Not all of the file got here. Add it again');
  await db.run(sql`UPDATE sounds SET ready = 1 WHERE id = ${id}`);
}

/** Its file goes by a trigger into the list of what is to be erased. */
export async function removeSound(db: Db, me: Viewer, id: string): Promise<void> {
  const { meta } = await db.run(sql`DELETE FROM sounds WHERE id = ${id} AND item_id IN ${ofTheirs(me)}`);
  if (!meta.changes) lost();
}

/** Those nothing came of. */
export const dropSilent = (db: Db, now: number) =>
  db.run(sql`DELETE FROM sounds WHERE NOT ready AND heard_at < ${now - SILENT_MS}`);
