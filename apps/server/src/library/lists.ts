import { type RouteChecked, type routes, type VideoCard, VideoList, type Viewer } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { listedPlaylist, nearPlaylists, playlistsAs } from '../access/playlists.ts';
import { listedItem, mayGive, nearSharedItems, notHidden, openVideo, videosAs } from '../access/videos.ts';
import { batch, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { inList, toVideo, type VideoRow } from './rows.ts';

const PAGE = 100;
type Asked = RouteChecked<typeof routes.library.videos>;

/** A video in playlists of its owner is seen by whoever sees the most open of them. */
export const levelOf = (i: SQL): SQL =>
  sql`COALESCE((SELECT CASE MAX(CASE lp.visibility WHEN 'public' THEN 2 WHEN 'unlisted' THEN 1 ELSE 0 END)
      WHEN 2 THEN 'public' WHEN 1 THEN 'unlisted' WHEN 0 THEN 'private' END
    FROM playlist_videos lv JOIN playlists lp ON lp.id = lv.playlist_id
    WHERE lv.video_id = ${i}.video_id AND lp.owner_id = ${i}.owner_id), ${i}.visibility)`;

// Each of these gives the same columns: video_id, title, since, by, level, folder, hidden, place.

export const mine = (me: Viewer): SQL =>
  sql`SELECT i.video_id, i.title, i.added_at AS since, NULL AS "by", ${levelOf(sql`i`)} AS level, NULL AS folder,
      0 AS hidden, 0 AS place FROM items i WHERE i.owner_id = ${me.id}`;

export const shared = (me: Viewer): SQL =>
  sql`SELECT i.video_id, i.title, MAX(i.added_at) AS since, u.username AS "by", MIN(i.visibility) AS level, NULL AS folder,
      0 AS hidden, 0 AS place
    FROM items i JOIN users u ON u.id = i.owner_id JOIN videos sv ON sv.id = i.video_id
    WHERE i.id IN ${nearSharedItems(me)} AND i.owner_id <> ${me.id} AND ${listedItem(me)}
      AND ${mayGive(sql`i.owner_id`, videosAs('sv'))}
    GROUP BY i.video_id`;

export const history = (me: Viewer): SQL =>
  sql`SELECT h.video_id, NULL AS title, h.played_at AS since, NULL AS "by", NULL AS level, NULL AS folder,
      0 AS hidden, 0 AS place FROM progress h WHERE h.user_id = ${me.id} AND h.played_at IS NOT NULL`;

export const going = sql`g.position > 0 AND NOT g.watched`;

const isHidden = sql`EXISTS (SELECT 1 FROM playlist_hidden h WHERE h.playlist_id = p.id AND h.video_id = m.video_id)`;
/** The names are those its owner gave. What it follows has folders. */
export const inPlaylists = (me: Viewer, which: SQL): SQL =>
  sql`SELECT m.video_id, oi.title, m.added_at AS since, NULL AS "by", NULL AS level, NULL AS folder,
      ${isHidden} AS hidden, m.position AS place
    FROM playlists p JOIN playlist_videos m ON m.playlist_id = p.id JOIN videos mv ON mv.id = m.video_id
    LEFT JOIN items oi ON oi.owner_id = p.owner_id AND oi.video_id = m.video_id
    WHERE ${which} AND ${notHidden(me, playlistsAs('p'), videosAs('mv'))}
  UNION ALL
  SELECT m.video_id, oi.title, p.created_at, NULL, NULL, rtrim(rtrim(m.path, replace(m.path, '/', '')), '/'),
      ${isHidden}, m.position
    FROM playlists p JOIN source_videos m ON m.source_id = p.source_id JOIN videos mv ON mv.id = m.video_id
    LEFT JOIN items oi ON oi.owner_id = p.owner_id AND oi.video_id = m.video_id
    WHERE ${which} AND ${notHidden(me, playlistsAs('p'), videosAs('mv'))}`;

/** Everything on their pages, each once: what a search looks through. */
const all = (me: Viewer): SQL =>
  sql`SELECT video_id, MAX(title) AS title, MAX(since) AS since, MAX("by") AS "by", MAX(level) AS level,
      MAX(folder) AS folder, 0 AS hidden, 0 AS place
    FROM (${mine(me)} UNION ALL SELECT * FROM (${shared(me)}) UNION ALL
      ${inPlaylists(me, sql`p.id IN ${nearPlaylists(me)} AND ${listedPlaylist(me)}`)})
    GROUP BY video_id`;

const TITLE = sql`COALESCE(mi.title, x.title, v.title)`;

/** The newest first: that's the one they think of. */
const within = (me: Viewer): SQL =>
  sql`(SELECT json_group_array(name) FROM (SELECT ip.name FROM playlist_videos iv JOIN playlists ip ON ip.id = iv.playlist_id
    WHERE iv.video_id = v.id AND ip.owner_id = ${me.id} ORDER BY iv.added_at DESC, ip.id))`;

interface More {
  /** Asks for each whether they can still open it. */
  closed?: boolean;
  /** Says for each which of their playlists it's in. */
  within?: boolean;
  where: SQL;
  end: SQL;
}
export const rowsOf = (me: Viewer, from: SQL, more: More): SQL =>
  sql`SELECT v.id AS key, ${TITLE} AS title, v.kind, v.ref, v.info, v.fails, mi.id IS NOT NULL AS mine, x."by", x.level,
      x.since, NULLIF(x.folder, '') AS folder, x.hidden, x.place, g.position AS at, g.duration AS length, g.watched,
      ${more.within ? within(me) : sql`NULL`} AS within, ${more.closed ? sql`NOT ${openVideo(me)}` : sql`0`} AS closed
    FROM (${from}) x JOIN videos v ON v.id = x.video_id
    LEFT JOIN items mi ON mi.owner_id = ${me.id} AND mi.video_id = v.id
    LEFT JOIN progress g ON g.user_id = ${me.id} AND g.video_id = v.id
    WHERE ${more.where} ${more.end}`;

function fromOf(me: Viewer, where: Asked['in']): SQL {
  if (where === 'mine') return mine(me);
  if (where === 'shared') return shared(me);
  if (where === 'history' || where === 'going') return history(me);
  if (where === 'all') return all(me);
  return inPlaylists(me, sql`p.id = ${where}`);
}

/** Every word somewhere in its name or folder. Not with LIKE: D1 refuses a pattern over 50 bytes, 16 letters of Hindi. */
const matches = (q: string): SQL[] =>
  q
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => sql`instr(lower(${TITLE} || ' ' || COALESCE(x.folder, '')), lower(${word})) > 0`);

export const inNoPlaylist = (me: Viewer): SQL =>
  sql`NOT EXISTS (SELECT 1 FROM playlist_videos nv JOIN playlists np ON np.id = nv.playlist_id
    WHERE nv.video_id = v.id AND np.owner_id = ${me.id})`;

export const isPlaylist = (where: Asked['in']): boolean => !VideoList.safeParse(where).success;

/** A page of videos. Whether they may see a playlist has been asked before this. */
export async function listVideos(db: Db, me: Viewer, asked: Asked) {
  const played = asked.in === 'history' || asked.in === 'going';
  const order = isPlaylist(asked.in) ? 'place' : 'new';

  const [value, up] = {
    place: [sql`x.place`, true] as const,
    new: [sql`x.since`, false] as const,
  }[order];
  const direction = sql.raw(up ? 'ASC' : 'DESC');
  const wanted: SQL[] = [
    sql`true`,
    ...matches(asked.q ?? ''),
    ...(asked.level && asked.in === 'mine' ? [sql`x.level = ${asked.level}`] : []),
    ...(asked.loose ? [inNoPlaylist(me)] : []),
    ...(asked.in === 'going' ? [going, openVideo(me)] : []),
  ];
  const from = fromOf(me, asked.in);
  const after = readCursor(asked.cursor);
  const past = sql.raw(up ? '>' : '<');
  if (order === 'new' && !played && asked.sort && asked.sort !== 'new')
    return byName(db, me, {
      ...{ from, where: sql.join(wanted, sql` AND `), up: asked.sort === 'az', after },
      within: asked.in === 'mine',
    });
  const page = rowsOf(me, from, {
    closed: asked.in === 'history',
    within: asked.in === 'mine',
    where: sql.join(
      [
        ...wanted,
        ...(after
          ? [sql`(${value} ${past} ${after[0]} OR (${value} = ${after[0]} AND v.id ${past} ${after[1]}))`]
          : []),
      ],
      sql` AND `,
    ),
    end: sql`ORDER BY ${value} ${direction}, v.id ${direction} LIMIT ${PAGE + 1}`,
  });
  const count = sql`SELECT count(*) AS n FROM (${rowsOf(me, from, { where: sql.join(wanted, sql` AND `), end: sql`` })})`;
  const [rows, counted] = after
    ? [await db.all<VideoRow>(page), null]
    : await batch(db, [read<VideoRow>(page), read<{ n: number }>(count)]);
  const shown = rows.slice(0, PAGE);
  const last = rows.length > PAGE ? shown.at(-1) : undefined;
  const key = { place: last?.place, new: last?.since }[order];
  return {
    videos: shown.map(toVideo),
    next: last && key !== undefined ? writeCursor([key, last.key]) : null,
    total: counted?.[0]?.n ?? null,
  };
}

/** As people sort: "Clip 2" before "Clip 10", and É with E. The database can only go by bytes. */
const NAMES = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** A page of `from` by name. Their names are read each time, and only this page's videos with all there is to them. */
async function byName(db: Db, me: Viewer, { from, where, within, up, after }: Named) {
  const all = await db.all<Name>(sql`SELECT key, title FROM (${rowsOf(me, from, { where, end: sql`` })})`);
  const compare = (a: Name, b: Name) =>
    (NAMES.compare(a.title, b.title) || (a.key < b.key ? -1 : Number(a.key > b.key))) * (up ? 1 : -1);
  all.sort(compare);
  const last = after && { title: String(after[0]), key: after[1] };
  const start = last ? all.findIndex((name) => compare(name, last) > 0) : 0;
  const page = start < 0 ? [] : all.slice(start, start + PAGE);
  const rows = await db.all<VideoRow>(
    rowsOf(me, from, { within, where: sql`v.id IN ${inList(page.map(({ key }) => key))}`, end: sql`` }),
  );
  const found = new Map(rows.map((row) => [row.key, toVideo(row)]));
  const end = page.at(-1);
  return {
    videos: page.flatMap(({ key }) => found.get(key) ?? []),
    next: end && start + PAGE < all.length ? writeCursor([end.title, end.key]) : null,
    total: after ? null : all.length,
  };
}
interface Name {
  key: string;
  title: string;
}
interface Named {
  from: SQL;
  where: SQL;
  within: boolean;
  up: boolean;
  after: ReturnType<typeof readCursor>;
}

/** Videos by key, in the order given, as this person sees them. Those they can't see are left out. */
export async function videosByKey(
  db: Db,
  me: Viewer,
  keys: readonly string[],
  /** Those of them they may see for another reason than the Library. */
  also: readonly string[] = [],
): Promise<VideoCard[]> {
  if (!keys.length) return [];
  const rows = await db.all<VideoRow>(selectByKey(me, keys, also));
  const found = new Map(rows.map((row) => [row.key, toVideo(row)]));
  return keys.flatMap((key) => found.get(key) ?? []);
}

const selectByKey = (me: Viewer, keys: readonly string[], also: readonly string[]): SQL => {
  const own = sql`(SELECT ${levelOf(sql`oi`)} FROM items oi WHERE oi.owner_id = ${me.id} AND oi.video_id = k.value)`;
  const since = sql`COALESCE((SELECT oi.added_at FROM items oi WHERE oi.owner_id = ${me.id} AND oi.video_id = k.value), 0)`;
  const from = sql`SELECT k.value AS video_id, NULL AS title, ${since} AS since, NULL AS "by", ${own} AS level,
      NULL AS folder, 0 AS hidden, 0 AS place FROM json_each(${JSON.stringify([...new Set(keys)])}) k`;
  return rowsOf(me, from, { where: sql`(${openVideo(me)} OR v.id IN ${inList(also)})`, end: sql`` });
};

/** What a playlist shows to everyone, in order: what's copied when it's saved into another. */
export async function keysIn(db: Db, me: Viewer, playlistId: string): Promise<string[]> {
  const rows = await db.all<{ key: string }>(sql`SELECT x.video_id AS key
    FROM (${inPlaylists(me, sql`p.id = ${playlistId}`)}) x WHERE NOT x.hidden ORDER BY x.place`);
  return rows.map((row) => row.key);
}

const writeCursor = (at: [string | number, string]): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(at))));
function readCursor(text: string | undefined): [string | number, string] | null {
  if (!text) return null;
  try {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const [value, key] = JSON.parse(new TextDecoder().decode(bytes)) as unknown[];
    return (typeof value === 'string' || typeof value === 'number') && typeof key === 'string' ? [value, key] : null;
  } catch {
    return null;
  }
}
