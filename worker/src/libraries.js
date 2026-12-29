// The Library on the hosted Sang: media items, and playlists of them. (A
// playlist is a `libraries` row, and /api/libraries, from before it had that name.)
//
// A media item is one Drive video, a YouTube video or a plain video link. Each
// account has an item once. It gets there when they add it, play its link in a
// room, or watch it. Taking it out of a playlist, or deleting the playlist,
// leaves the item in the Library. Signed-in people make playlists; whoever made
// one (or the admin, for one the admin can see) changes or deletes it.
//
// A playlist is flat, and one of two things:
//   someone's own   videos in the order they chose, from anywhere
//   imported        what one Drive folder or YouTube playlist holds, as it is
//                   there: nothing is added, moved or taken out here
// An imported one is a playlist whose only item is that source (`sourceOf`), so
// a source is an item too, but it's never listed among the videos. (Playlists
// from before this could hold a folder among videos; those stay as they were.)
// Adding a playlist to another copies its videos in.
//
// Playlists and items are private, unlisted or public (./access.js). An item in
// a playlist is seen by whoever sees that playlist, so only items in no playlist
// have a level of their own. A room uses the playlists its owner chose: private
// ones of the owner's own are shared with whoever is in the room. A room with
// none chosen shares nothing: each person there sees their own.
//
// What's in a source is kept in D1 (drive_folders, youtube_playlists) and listed
// again when it's over half an hour old.
import {
  listDriveFolder, listYouTubePlaylist, youTubeAt, lookUpDrive, lookUpYouTube, parseMediaLink, linkTitle, driveThumb, isSource,
  DRIVE_PLAYABLE, DriveError, YouTubeError, parseZipEntry,
} from '../../sources.js';
import { copiesOn, copyFor, copyView, copiesOf } from './copies.js';
import { audioStorageOn, deleteMediaAudioFiles, tracksForMedia } from './audio.js';
import { decodeVideoKey } from '../../audio-format.js';
import { canSeeZipFilm, keepZip, knownZip, refOf, releaseZips, sorted, titleOf, videosOf, zipFilmsFor, zipOf, ZipError, STALE_MS as ZIP_STALE } from './zips.js';
import { canOpen, forget, isAdded, isBlocked, isLevel, listedFor, mediaVisibleFor, newShareKey, remember, SHARE_KEY } from './access.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const STALE_MS = 30 * 60_000;
const LIB_ID = /^[a-z0-9-]{1,40}$/;
const MEDIA_ID = /^[\w-]{1,64}$/;
const MAX_ITEMS = 500;
const MAX_MINE = 2000;
const MAX_SHARED = 200;
const MAX_LIBRARIES = 100;
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const TYPE = { drive_folder: 'drive', youtube_playlist: 'ytPlaylist', zip: 'zip', drive_file: 'driveFile', youtube: 'youtube', link: 'link' };
const newMediaId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
class MediaError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

// The source an imported playlist follows, or null for someone's own.
const sourceOf = (l) => (l.items.length === 1 && isSource(l.items[0].kind) ? l.items[0] : null);
const FOLLOWS = { drive_folder: 'This playlist shows what’s in its Drive folder, so change it there. To make a list of your own, save its videos to one of your playlists', youtube_playlist: 'This playlist shows what’s in the YouTube playlist, so change it there. To make a list of your own, save its videos to one of your playlists', zip: 'This playlist shows what’s in the zip, so it can’t be changed here. To make a list of your own, save its videos to one of your playlists' };
const ALONE = 'A Drive folder, a YouTube playlist or a zip is a playlist of its own: add it without choosing a playlist';

// Libraries matching an SQL condition on `l` (and its parameters), with their
// items. Every read goes through here, so the condition is what decides who
// sees them.
async function librariesWhere(env, where, ...args) {
  const { results } = await env.DB.prepare(
    `SELECT l.*, u.username AS owner_name FROM libraries l JOIN users u ON u.id = l.owner_id WHERE ${where} ORDER BY l.created_at`,
  ).bind(...args).all();
  if (!results.length) return [];
  const { results: rows } = await env.DB.prepare(
    `SELECT li.library_id, li.position, m.* FROM library_items li JOIN media m ON m.id = li.media_id JOIN libraries l ON l.id = li.library_id WHERE ${where} ORDER BY li.library_id, li.position, li.added_at`,
  ).bind(...args).all();
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    owner: r.owner_id,
    by: r.owner_name,
    visibility: r.visibility,
    key: r.share_key,
    hidden: parse(r.hidden, []),
    items: rows.filter((x) => x.library_id === r.id).map(mediaRow),
  }));
}

// What this account sees listed: its own, public ones, and unlisted ones it opened.
const visibleLibraries = (env, user) => librariesWhere(env, listedFor('l', 'library'), user.id);

// What this account sees in a room (which it may open: the caller checks).
// Someone else's private library counts only in a room of its own owner's.
const librariesInRoom = (env, room, user) => {
  const ids = roomLibraries(room);
  if (!ids) return visibleLibraries(env, user);
  return librariesWhere(
    env,
    "l.id IN (SELECT value FROM json_each(?1)) AND (l.visibility IN ('public', 'unlisted') OR l.owner_id = ?2 OR l.owner_id = ?3)",
    JSON.stringify(ids), room.owner_id, user.id,
  );
};

// The ids of a room's libraries, as this account may know them (null: none chosen).
export async function roomLibraryIds(env, room, user) {
  if (!roomLibraries(room)) return null;
  return (await librariesInRoom(env, room, user)).map((l) => l.id);
}

// Which of these may this account put in a room of its own?
export async function usableLibraries(env, user, ids) {
  const have = new Set((await visibleLibraries(env, user)).map((l) => l.id));
  return [...new Set(ids)].filter((id) => have.has(id));
}

const mediaRow = (m) => ({
  id: m.id, owner: m.owner_id, kind: m.kind, ref: m.ref, title: m.title, info: parse(m.info, {}), created: m.created_at,
  visibility: m.visibility, key: m.share_key, by: m.owner_name, fails: m.fails,
});
const LOOSE = 'NOT EXISTS (SELECT 1 FROM library_items li WHERE li.media_id = m.id)';

// Every video in this person's Library, newest first, each with the ids of the
// playlists it's in (`lists`: only those this person can see).
async function myMedia(env, user) {
  const { results } = await env.DB.prepare(
    `SELECT m.*, (SELECT json_group_array(li.library_id) FROM library_items li JOIN libraries l ON l.id = li.library_id
       WHERE li.media_id = m.id AND ${listedFor('l', 'library')}) AS lists
     FROM media m WHERE m.owner_id = ?1 ORDER BY m.created_at DESC`,
  ).bind(user.id).all();
  return results.filter((m) => !isSource(m.kind)).map((m) => ({ ...mediaRow(m), lists: parse(m.lists, []) }));
}

// Those of them in no playlist.
async function looseMedia(env, user) {
  if (!user) return [];
  const { results } = await env.DB.prepare(
    `SELECT m.* FROM media m WHERE m.owner_id = ? AND ${LOOSE} ORDER BY m.created_at DESC`,
  ).bind(user.id).all();
  return results.map(mediaRow);
}

// Other people's items in no library: public ones, and unlisted ones this
// account opened by link.
async function sharedMedia(env, user) {
  if (!user) return [];
  const { results } = await env.DB.prepare(
    `SELECT m.*, u.username AS owner_name FROM media m JOIN users u ON u.id = m.owner_id WHERE m.owner_id <> ?1 AND ${listedFor('m', 'media')} AND ${LOOSE} ORDER BY m.created_at DESC LIMIT ${MAX_SHARED}`,
  ).bind(user.id).all();
  return results.map(mediaRow);
}

// A Drive folder's list: from D1, or from Drive (and kept) when missing or `force`.
// `strict`: only Drive's own answer will do, never an earlier one.
async function folder(env, id, { force = false, strict = false } = {}) {
  const row = await env.DB.prepare('SELECT * FROM drive_folders WHERE id = ?').bind(id).first();
  if (row && !force) return { name: row.name, files: parse(row.files, []), at: row.listed_at };
  if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive folders need the site’s Drive API key (SANG_DRIVE_KEY).');
  let found;
  try {
    found = await listDriveFolder(id, env.SANG_DRIVE_KEY, referer(env), { api: env.SANG_DRIVE_API || undefined, maxFiles: 2000 });
  } catch (err) {
    if (err instanceof DriveError) throw err;
    if (row && !strict) return { name: row.name, files: parse(row.files, []), at: row.listed_at };
    throw new DriveError('Couldn’t reach Google Drive.');
  }
  const at = Date.now();
  await env.DB.prepare('INSERT INTO drive_folders (id, name, files, listed_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, files = excluded.files, listed_at = excluded.listed_at')
    .bind(id, found.name, JSON.stringify(found.files), at).run();
  return { name: found.name, files: found.files, at };
}
// The same for a YouTube playlist. A full list isn't replaced by a partial one
// (the key's limit is used up for the day, say).
async function ytPlaylist(env, id, { force = false, strict = false } = {}) {
  const row = await env.DB.prepare('SELECT * FROM youtube_playlists WHERE id = ?').bind(id).first();
  const kept = row && { name: row.name, videos: parse(row.videos, []), partial: row.partial, at: row.listed_at };
  if (kept && !force) return kept;
  let found;
  try {
    found = await listYouTubePlaylist(id, env.SANG_YOUTUBE_KEY || env.SANG_DRIVE_KEY || '', referer(env), youTubeAt(env.SANG_YOUTUBE_API));
  } catch (err) {
    if (err instanceof YouTubeError) throw err;
    if (kept && !strict) return kept;
    throw new YouTubeError('Couldn’t reach YouTube.');
  }
  if (found.partial && kept && !kept.partial) found = kept;
  const at = Date.now();
  await env.DB.prepare('INSERT INTO youtube_playlists (id, name, videos, partial, listed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, videos = excluded.videos, partial = excluded.partial, listed_at = excluded.listed_at')
    .bind(id, found.name, JSON.stringify(found.videos), found.partial, at).run();
  return { ...found, at };
}
const listSource = (env, m, opts) => (m.kind === 'youtube_playlist' ? ytPlaylist(env, m.ref, opts) : m.kind === 'zip' ? zipOf(env, m.ref, opts) : folder(env, m.ref, opts));

// A playlist's videos in order, a source opened out, without the hidden ones.
async function videosIn(env, l) {
  const out = [];
  for (const m of l.items) {
    if (m.kind === 'youtube_playlist') {
      out.push(...(await ytPlaylist(env, m.ref)).videos.map((v) => ({ kind: 'youtube', ref: v.id, title: v.title })));
    } else if (m.kind === 'zip') {
      out.push(...videosOf(await zipOf(env, m.ref)));
    } else if (m.kind === 'drive_folder') {
      const { files } = await folder(env, m.ref);
      out.push(...[...files].sort((a, b) => a.rel.localeCompare(b.rel, 'en', { numeric: true }))
        .map((x) => ({ kind: 'drive_file', ref: x.id, title: x.name.replace(/\.[a-z0-9]{2,4}$/i, ''), info: { size: x.size, version: x.version, file: x.name } })));
    } else out.push(m);
  }
  const key = (v) => `${{ youtube: 'yt', drive_file: 'drive' }[v.kind] || 'url'}:${v.ref}`;
  return out.filter((v) => !l.hidden.includes(key(v)));
}
const referer = (env) => `${env.SANG_PUBLIC_URL || 'https://localhost'}/`;
const knownFolder = async (env, id) => {
  const row = await env.DB.prepare('SELECT name, listed_at, files FROM drive_folders WHERE id = ?').bind(id).first();
  return row ? { name: row.name, at: row.listed_at, count: parse(row.files, []).length } : null;
};

// How a page sees one item.
async function itemView(env, m) {
  const base = { key: m.id, mediaId: m.id, type: TYPE[m.kind] || 'link', kind: m.kind, id: m.ref, ref: m.ref, name: m.title, ...(m.fails >= FAILING ? { failing: true } : {}) };
  if (m.kind === 'drive_folder') {
    const f = await knownFolder(env, m.ref);
    return { ...base, name: f?.name || m.title, count: f ? f.count : null, at: f?.at || null, url: `https://drive.google.com/drive/folders/${m.ref}` };
  }
  if (m.kind === 'zip') {
    // Not the link itself: it may be one only its owner should have.
    const z = await knownZip(env, m.ref);
    return { ...base, id: m.id, ref: m.id, name: z?.name || m.title, count: z ? z.count : null, at: z?.at || null };
  }
  if (m.kind === 'youtube_playlist') {
    const p = await env.DB.prepare('SELECT name, listed_at, partial, videos FROM youtube_playlists WHERE id = ?').bind(m.ref).first();
    return { ...base, name: p?.name || m.title, count: p ? parse(p.videos, []).length : null, at: p?.listed_at || null, ...(p?.partial ? { partial: p.partial } : {}), url: `https://www.youtube.com/playlist?list=${m.ref}` };
  }
  if (m.kind === 'drive_file') return { ...base, url: `https://drive.google.com/file/d/${m.ref}/view`, thumb: driveThumb(m.ref) };
  if (m.kind === 'youtube') return { ...base, url: `https://www.youtube.com/watch?v=${m.ref}`, thumb: `https://i.ytimg.com/vi/${m.ref}/mqdefault.jpg` };
  return { ...base, url: m.ref };
}

const manages = (user, l) => user.id === l.owner || user.role === 'admin';

// The parts of a library or an item that say who sees it. `owned` is the
// person asking; the link's key goes only to them and to those who can open it.
const sharing = (user, x) => ({
  visibility: x.visibility,
  owned: user.id === x.owner,
  ...(user.id === x.owner ? {} : { by: x.by }),
  ...(user.id === x.owner || x.visibility !== 'private' ? { share: x.key } : {}),
});

async function view(env, user) {
  const [libs, mine, shared, copies] = await Promise.all([visibleLibraries(env, user), myMedia(env, user), sharedMedia(env, user), copiesOf(env)]);
  // A copy's address is all it takes to play it, so a video in a zip has one here only for those who may play it.
  const inZips = [...libs.flatMap((l) => l.items), ...mine, ...shared].filter((m) => m.kind === 'link' && parseZipEntry(m.ref)).map((m) => m.ref);
  const playable = await zipFilmsFor(env, user, inZips);
  for (const ref of inZips) if (!playable.has(ref)) copies.delete(`link:${ref}`);
  const one = async (m) => ({ ...await itemView(env, m), ...(copies.has(`${m.kind}:${m.ref}`) ? { copy: copies.get(`${m.kind}:${m.ref}`) } : {}) });
  const items = (list) => Promise.all(list.map(async (m) => ({ ...await one(m), ...(m.lists ? { lists: m.lists, added: m.created } : {}), ...sharing(user, m) })));
  return {
    canManage: Boolean(user),
    onPC: false,
    driveKey: Boolean(env.SANG_DRIVE_KEY),
    folders: [],
    libraries: await Promise.all(libs.map(async (l) => {
      const its = await Promise.all(l.items.map(one));
      return { id: l.id, name: l.name, hidden: manages(user, l) ? l.hidden : [], mine: manages(user, l), ...sharing(user, l), items: its, sources: its };
    })),
    media: await items(mine),
    shared: await items(shared),
  };
}

// A name someone typed for a video.
const cleanName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '');

// What a video goes by when nobody named it: its name on Drive or YouTube, or the link's own.
async function ownName(env, { kind, ref }) {
  if (kind === 'youtube') return lookUpYouTube(ref);
  if (kind !== 'drive_file') return linkTitle(ref);
  if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive links need the site’s Drive API key (SANG_DRIVE_KEY).');
  return (await lookUpDrive(ref, env.SANG_DRIVE_KEY, referer(env), env.SANG_DRIVE_API || undefined)).name.replace(/\.[a-z0-9]{2,4}$/i, '');
}

// The name this person has for a video in their Library, or null.
export async function nameOf(env, userId, { kind, ref }) {
  const row = await env.DB.prepare('SELECT title FROM media WHERE owner_id = ? AND kind = ? AND ref = ? ORDER BY created_at LIMIT 1').bind(userId, kind, ref).first();
  return row?.title || null;
}

// A pasted link (or an old { drive } source) as a new media item, checked
// against Drive or YouTube so a wrong link is said at once.
async function newMedia(env, user, input) {
  const text = typeof input === 'string' ? input : input?.link ?? input?.drive ?? '';
  if (input && typeof input === 'object' && (input.path !== undefined || input.folder !== undefined)) {
    throw new MediaError('PC folders need a PC running Sang');
  }
  const bare = String(text).trim();
  const found = parseMediaLink(bare) || (/^[\w-]{20,}$/.test(bare) ? { kind: 'drive_folder', ref: bare } : null);
  if (!found) throw new MediaError('Paste a Google Drive, YouTube, zip or video link');
  const custom = cleanName(input?.title);
  let title = custom;
  let info = {};
  if (found.kind === 'drive_folder') {
    // Asked of Drive now, not read from what someone else's library listed before:
    // a folder no longer shared mustn't open for a new person from our copy.
    const listed = await folder(env, found.ref, { force: true, strict: true });
    title = custom || listed.name;
  } else if (found.kind === 'youtube_playlist') {
    title = custom || (await ytPlaylist(env, found.ref, { force: true, strict: true })).name;
  } else if (found.kind === 'zip') {
    title = custom || (await zipOf(env, found.ref, { force: true, strict: true })).name;
  } else if (found.kind === 'drive_file') {
    if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive links need the site’s Drive API key (SANG_DRIVE_KEY).');
    const f = await lookUpDrive(found.ref, env.SANG_DRIVE_KEY, referer(env), env.SANG_DRIVE_API || undefined);
    title = custom || f.name.replace(/\.[a-z0-9]{2,4}$/i, '');
    info = { size: f.size, version: f.version, file: f.name };
  } else if (found.kind === 'youtube') {
    title = custom || await ownName(env, found);
  } else {
    title = custom || await ownName(env, found);
  }
  return { id: newMediaId(), owner: user.id, kind: found.kind, ref: found.ref, title: title || 'Video', named: Boolean(custom), info, visibility: 'private', key: newShareKey() };
}

// Into their Library, once: the id of the item they have now, which is the one
// they already had when the same link comes again.
async function saveMedia(env, m) {
  await env.DB.prepare(`INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE NOT EXISTS (SELECT 1 FROM media WHERE owner_id = ?2 AND kind = ?3 AND ref = ?4)`)
    .bind(m.id, m.owner, m.kind, m.ref, m.title, JSON.stringify(m.info || {}), Date.now(), m.visibility || 'private', m.key || newShareKey()).run();
  const row = await env.DB.prepare('SELECT id, title FROM media WHERE owner_id = ? AND kind = ? AND ref = ? ORDER BY created_at LIMIT 1').bind(m.owner, m.kind, m.ref).first();
  // It got there a moment before (playing puts it there too): the name typed now is the one.
  if (row && m.named && row.title !== m.title) await env.DB.prepare('UPDATE media SET title = ? WHERE id = ?').bind(m.title, row.id).run();
  return row?.id || m.id;
}

// What someone just played or watched, into their own Library: a link pasted in
// a room (room.js) or a video they started (POST /api/progress). It's private,
// and only theirs. A video they already have, alone or inside a playlist they
// imported, isn't added again. Drive and YouTube aren't asked: it played.
// A video opened, or didn't, when someone went to play it. Two tries in a row
// that didn't, at least half a minute apart, and it gets a note in the Library of
// everyone who has it; one that did takes it away. Nothing is ever deleted for it.
const FAILING = 2;
const APART_MS = 30_000;
export async function noteLink(env, item, opened) {
  if (!item?.ref || !env?.DB) return;
  const now = Date.now();
  await (opened
    ? env.DB.prepare('UPDATE media SET fails = 0, failed_at = 0 WHERE kind = ? AND ref = ? AND fails > 0').bind(item.kind, item.ref)
    : env.DB.prepare('UPDATE media SET fails = fails + 1, failed_at = ? WHERE kind = ? AND ref = ? AND failed_at < ?').bind(now, item.kind, item.ref, now - APART_MS)
  ).run().catch((err) => console.error(err));
}

export async function keepWatched(env, userId, { kind, ref, title, info }) {
  if (!userId || !ref || !(kind === 'link' || (/^[\w-]+$/.test(ref) && (kind === 'youtube' ? ref.length === 11 : kind === 'drive_file' && ref.length >= 20)))) return;
  await env.DB.prepare(`INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'private', ?8
    WHERE NOT EXISTS (SELECT 1 FROM media WHERE owner_id = ?2 AND kind = ?3 AND ref = ?4)
      AND NOT (?3 = 'drive_file' AND EXISTS (SELECT 1 FROM media m JOIN drive_folders d ON d.id = m.ref
        WHERE m.owner_id = ?2 AND m.kind = 'drive_folder' AND instr(d.files, ?9) > 0))
      AND NOT (?3 = 'youtube' AND EXISTS (SELECT 1 FROM media m JOIN youtube_playlists y ON y.id = m.ref
        WHERE m.owner_id = ?2 AND m.kind = 'youtube_playlist' AND instr(y.videos, ?9) > 0))
      AND NOT (?3 = 'link' AND ?10 <> '' AND EXISTS (SELECT 1 FROM media m JOIN zips z ON z.url = m.ref
        WHERE m.owner_id = ?2 AND m.kind = 'zip' AND z.id = ?10))
      AND (SELECT COUNT(*) FROM media WHERE owner_id = ?2) < ${MAX_MINE}`)
    .bind(newMediaId(), userId, kind, ref, String(title || '').trim().slice(0, 140) || 'Video', JSON.stringify(info || {}), Date.now(), newShareKey(), `"${ref}"`, kind === 'link' ? parseZipEntry(ref)?.id || '' : '').run();
}

// Videos into a playlist, after what's there and in this order, each into the
// Library of whoever adds it too. Those it has already are skipped, and so is
// what doesn't fit; returns how many went in and how many didn't fit. All in a
// few statements, whatever the length.
// In a playlist an item follows the playlist: any level of its own ends here, so
// a public link can't be left open behind a private playlist.
async function addVideos(env, user, l, videos) {
  const name = (v) => `${v.kind}:${v.ref}`;
  const have = new Set(l.items.map(name));
  const fresh = videos.filter((v) => !have.has(name(v)) && have.add(name(v)));
  const list = fresh.slice(0, Math.max(0, MAX_ITEMS - l.items.length));
  const now = Date.now();
  if (list.length) {
    const rows = JSON.stringify(list.map((v) => ({
      id: newMediaId(), kind: v.kind, ref: v.ref, title: String(v.title || '').trim().slice(0, 200) || 'Video', info: JSON.stringify(v.info || {}), key: newShareKey(),
    })));
    const of = (k) => `json_extract(j.value, '$.${k}')`;
    await env.DB.prepare(`INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key)
      SELECT ${of('id')}, ?1, ${of('kind')}, ${of('ref')}, ${of('title')}, ${of('info')}, ?3 - j.key, 'private', ${of('key')} FROM json_each(?2) j
      WHERE NOT EXISTS (SELECT 1 FROM media m WHERE m.owner_id = ?1 AND m.kind = ${of('kind')} AND m.ref = ${of('ref')})`).bind(user.id, rows, now).run();
    await env.DB.prepare(`INSERT INTO library_items (library_id, media_id, position, added_at)
      SELECT ?3, (SELECT m.id FROM media m WHERE m.owner_id = ?1 AND m.kind = ${of('kind')} AND m.ref = ${of('ref')} ORDER BY m.created_at LIMIT 1),
        (SELECT COALESCE(MAX(li.position), -1) FROM library_items li WHERE li.library_id = ?3) + 1 + j.key, ?4
      FROM json_each(?2) j WHERE true ON CONFLICT DO NOTHING`).bind(user.id, rows, l.id, now).run();
    const inIt = '(SELECT media_id FROM library_items WHERE library_id = ?)';
    await env.DB.prepare(`UPDATE media SET visibility = 'private' WHERE visibility <> 'private' AND id IN ${inIt}`).bind(l.id).run();
    await env.DB.prepare(`DELETE FROM opened WHERE kind = 'media' AND item_id IN ${inIt}`).bind(l.id).run();
  }
  return { added: list.length, left: fresh.length - list.length };
}

// What a request wants in a playlist, as videos (or one source on its own), in
// the order given. Each entry is one of:
//   { media }          a video of their own, by its id
//   { playlist }       everything in a playlist they can see
//   { link, title? }   a pasted link, looked up first
// With `known` a link that comes with a title isn't looked up: it's from
// something they already had open, like a room's queue.
async function wanted(env, user, list, { known = false } = {}) {
  const ids = [...new Set(list.flatMap((x) => (typeof x?.media === 'string' ? [x.media] : [])))];
  const own = new Map();
  if (ids.length) {
    const { results } = await env.DB.prepare('SELECT * FROM media WHERE owner_id = ? AND id IN (SELECT value FROM json_each(?))').bind(user.id, JSON.stringify(ids)).all();
    for (const m of results) if (!isSource(m.kind)) own.set(m.id, mediaRow(m));
  }
  const out = [];
  for (const x of list) {
    if (x?.media !== undefined) {
      if (!own.has(x.media)) throw new MediaError('One of those isn’t in your Library any more', 404);
      out.push(own.get(x.media));
    } else if (x?.playlist !== undefined) {
      const [l] = await librariesWhere(env, `l.id = ?2 AND ${listedFor('l', 'library')}`, user.id, String(x.playlist));
      if (!l) throw new MediaError(GONE, 404);
      out.push(...await videosIn(env, l));
    } else {
      const found = known && typeof x?.title === 'string' && x.title.trim() ? parseMediaLink(x.link) : null;
      out.push(found && !isSource(found.kind) ? { ...found, title: x.title } : await newMedia(env, user, x));
    }
  }
  if (out.length > 1 && out.some((m) => isSource(m.kind))) throw new MediaError(ALONE);
  return out;
}
const asList = (v) => (Array.isArray(v) ? v : []);
const tooMany = () => json(400, { error: `A playlist holds up to ${MAX_ITEMS} videos` });

// A new playlist. One source makes an imported one, which goes by its source's
// name unless they gave it another.
async function makePlaylist(env, user, { name, visibility = 'private', list }) {
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM libraries WHERE owner_id = ?').bind(user.id).first();
  if (n >= MAX_LIBRARIES) throw new MediaError('That’s a lot of playlists: delete one first');
  const source = list.length === 1 && isSource(list[0].kind) ? list[0] : null;
  if (source) {
    const had = (await librariesWhere(env, 'l.owner_id = ?', user.id)).find((l) => sourceOf(l)?.kind === source.kind && sourceOf(l).ref === source.ref);
    if (had) throw new MediaError(`You already have that, as “${had.name}”`);
  }
  if (source?.kind === 'zip') await keepZip(env, user, await zipOf(env, source.ref));
  const called = String(name || source?.title || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!called) throw new MediaError('Give the playlist a name');
  // Random, so an id is never used twice and says nothing about other people's libraries.
  const id = `${slug(called) || 'playlist'}-${newShareKey().slice(0, 8)}`;
  await env.DB.prepare('INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at, visibility, share_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, called, user.id, '[]', '[]', Date.now(), visibility, newShareKey()).run();
  return { made: id, ...await addVideos(env, user, { id, items: [] }, list) };
}

// Sources no playlist follows any more (their videos were never items).
const dropSources = async (env, items) => {
  await env.DB.prepare(
    "DELETE FROM media WHERE kind IN ('drive_folder', 'youtube_playlist', 'zip') AND id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM library_items li WHERE li.media_id = media.id)",
  ).bind(JSON.stringify(items.filter((m) => isSource(m.kind)).map((m) => m.id))).run();
  await releaseZips(env, items.filter((m) => m.kind === 'zip').map((m) => m.ref));
};

const failed = (err) => {
  const known = err instanceof DriveError || err instanceof YouTubeError || err instanceof MediaError || err instanceof ZipError;
  return json(err.status || 400, { error: known ? err.message : 'That didn’t work' });
};

const GONE = 'There’s no playlist by that name, or it’s private';
const badLevel = () => json(400, { error: 'Say who can see it: public, unlisted or private' });

// The rooms that use a library.
async function roomsUsing(env, id) {
  const { results } = await env.DB.prepare('SELECT id, name, libraries, active_people FROM rooms WHERE libraries IS NOT NULL').all();
  return results.filter((r) => (roomLibraries(r) || []).includes(id));
}

//   GET  /api/libraries                what you can see (signed in)
//   POST /api/libraries                { name?, add?, videos?, visibility? }   (media, sources: from older pages)
//   POST /api/libraries/<id>           { name?, add?, videos?, remove?, move?, hide?, show? }   its maker or the admin
//                                      { visibility }   its maker only
//   POST /api/libraries/<id>/refresh
//   POST /api/libraries/<id>/delete
//   POST /api/libraries/<id>/forget    someone else's unlisted one, off your list
// `add` is one entry and `videos` a list of them (see `wanted`). An answer that
// added some says how many, and how many didn't fit (`added`, `left`). An
// imported playlist refuses add, videos, remove and move.
// `nudge(rooms)` tells rooms with people in them that their libraries changed.
export async function librariesApi(env, req, user, id, action, nudge = async () => {}) {
  if (!user) return json(401, { error: 'Sign in to manage playlists' });
  if (req.method === 'GET' && !id) return json(200, await view(env, user));
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }

  if (!id) {
    if (body?.visibility !== undefined && !isLevel(body.visibility)) return badLevel();
    const looked = [...asList(body?.sources), ...(body?.add ? [body.add] : [])];
    const known = [...asList(body?.media).map((media) => ({ media })), ...asList(body?.videos)];
    if (looked.length + known.length > MAX_ITEMS) return tooMany();
    if (!looked.length && !String(body?.name ?? '').trim()) return json(400, { error: 'Give the playlist a name' });
    try {
      const list = [...await wanted(env, user, looked), ...await wanted(env, user, known, { known: true })];
      if (list.length > 1 && list.some((m) => isSource(m.kind))) throw new MediaError(ALONE);
      const done = await makePlaylist(env, user, { name: body?.name, visibility: body?.visibility, list });
      return json(201, { ...await view(env, user), ...done });
    } catch (err) { return failed(err); }
  }

  if (!LIB_ID.test(id)) return json(404, { error: GONE });
  // One you can't see answers as if it weren't there.
  const [lib] = await librariesWhere(env, `l.id = ?2 AND ${listedFor('l', 'library')}`, user.id, id);
  if (!lib) return json(404, { error: GONE });
  if (action === 'forget') {
    await forget(env, 'library', id, user);
    return json(200, await view(env, user));
  }
  if (!manages(user, lib)) return json(403, { error: 'Only whoever made the playlist can change it' });

  if (action === 'delete') {
    await env.DB.prepare('DELETE FROM library_items WHERE library_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM libraries WHERE id = ?').bind(id).run();
    await dropSources(env, lib.items);
    await forget(env, 'library', id);
    // Out of the rooms that used it. A room left with none keeps an empty list:
    // that isn't the same as never having chosen.
    const used = await roomsUsing(env, id);
    for (const r of used) {
      await env.DB.prepare('UPDATE rooms SET libraries = ? WHERE id = ?').bind(JSON.stringify(roomLibraries(r).filter((l) => l !== id)), r.id).run();
    }
    await nudge(used);
    return json(200, await view(env, user));
  }
  if (action === 'refresh') {
    try {
      for (const m of lib.items.filter((x) => isSource(x.kind))) await listSource(env, m, { force: true });
    } catch (err) { return json(502, { error: err.message }); }
    return json(200, await view(env, user));
  }
  if (action) return json(404, { error: 'Not found' });

  const source = sourceOf(lib);
  if (source && (body.add || body.videos || body.sources || body.remove !== undefined || body.move)) return json(400, { error: FOLLOWS[source.kind] });

  if (body.visibility !== undefined) {
    if (user.id !== lib.owner) return json(403, { error: 'Only whoever made the playlist chooses who sees it' });
    if (!isLevel(body.visibility)) return badLevel();
    await env.DB.prepare('UPDATE libraries SET visibility = ?, share_key = COALESCE(share_key, ?) WHERE id = ?').bind(body.visibility, newShareKey(), id).run();
    await nudge(await roomsUsing(env, id));
  }

  let { name, hidden } = lib;
  if (body.name !== undefined) {
    name = String(body.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the playlist a name' });
  }
  let done = {};
  if (body.add || body.videos || Array.isArray(body.sources)) {
    let list;
    try {
      list = [...await wanted(env, user, [...asList(body.sources), ...(body.add ? [body.add] : [])]), ...await wanted(env, user, asList(body.videos).slice(0, MAX_ITEMS + 1), { known: true })];
      if (list.some((m) => isSource(m.kind))) throw new MediaError(ALONE);
    } catch (err) { return failed(err); }
    // Replacing every item at once (older pages change a list this way).
    if (Array.isArray(body.sources)) {
      await env.DB.prepare('DELETE FROM library_items WHERE library_id = ?').bind(id).run();
      await dropSources(env, lib.items);
      lib.items = [];
    }
    done = await addVideos(env, user, lib, list);
    if (!done.added && done.left) return tooMany();
    if (!done.added && list.length) return json(400, { error: list.length > 1 ? 'Those are all in this playlist already' : 'That’s already in this playlist' });
  }
  const out = [].concat(body.remove ?? []).filter((x) => lib.items.some((m) => m.id === x));
  if (out.length) {
    await env.DB.prepare('DELETE FROM library_items WHERE library_id = ? AND media_id IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(out)).run();
    await dropSources(env, lib.items);
  }
  if (body.move && typeof body.move.media === 'string' && Number.isInteger(body.move.to)) {
    const order = lib.items.map((m) => m.id).filter((x) => x !== body.move.media);
    if (order.length !== lib.items.length) {
      order.splice(Math.max(0, Math.min(order.length, body.move.to)), 0, body.move.media);
      await env.DB.prepare('UPDATE library_items SET position = COALESCE((SELECT j.key FROM json_each(?1) j WHERE j.value = media_id), position) WHERE library_id = ?2')
        .bind(JSON.stringify(order), id).run();
    }
  }
  const names = (v) => [].concat(v ?? []).filter((h) => typeof h === 'string' && h.length <= 2100).slice(0, 500);
  if (body.hide !== undefined) hidden = [...new Set([...hidden, ...names(body.hide)])].slice(0, 2000);
  if (body.show !== undefined) hidden = hidden.filter((h) => !names(body.show).includes(h));
  await env.DB.prepare('UPDATE libraries SET name = ?, hidden = ? WHERE id = ?').bind(name, JSON.stringify(hidden), id).run();
  return json(200, { ...await view(env, user), ...done });
}

// Videos of one person's out of their Library, their playlists and their history.
async function removeItems(env, owner, items) {
  if (!items.length) return;
  const ids = JSON.stringify(items.map((m) => m.id));
  const keys = JSON.stringify(items.map((m) => `${{ youtube: 'yt', drive_file: 'drive' }[m.kind] || 'url'}:${m.ref}`));
  const these = '(SELECT value FROM json_each(?))';
  await deleteMediaAudioFiles(env, items.map((m) => m.id));
  await env.DB.prepare(`DELETE FROM library_items WHERE media_id IN ${these}`).bind(ids).run();
  await env.DB.prepare(`DELETE FROM media WHERE id IN ${these}`).bind(ids).run();
  await env.DB.prepare(`DELETE FROM opened WHERE kind = 'media' AND item_id IN ${these}`).bind(ids).run();
  await env.DB.prepare(`DELETE FROM watch_progress WHERE user_id = ? AND media_key IN ${these}`).bind(owner, keys).run();
}

//   POST /api/media              { link, title?, visibility? }   one of your own; a folder or a
//                                YouTube playlist becomes a playlist (`made`: its id)
//                                (one you have already takes the name, if one came along: `renamed`)
//   POST /api/media/<id>         { visibility }   who sees your own item (in no playlist)
//                                { title }        your own item's name, everywhere it's listed; empty: its first one back
//   POST /api/media/<id>/delete  your own item: out of your Library, its playlists and Continue watching
//   POST /api/media/delete       { ids }   the same for many, only ever your own
//   POST /api/media/<id>/forget  someone else's unlisted one, off your list
export async function mediaApi(env, req, user, id, action) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (req.method === 'GET' && !id) return json(200, { media: (await view(env, user)).media });
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }
  if (!id) {
    if (body?.visibility !== undefined && !isLevel(body.visibility)) return badLevel();
    const mine = await myMedia(env, user);
    if (mine.length >= MAX_MINE) return json(400, { error: 'That’s a lot of videos: remove some first' });
    let m;
    try { m = await newMedia(env, user, body); } catch (err) { return failed(err); }
    if (isSource(m.kind)) {
      try {
        const done = await makePlaylist(env, user, { name: m.title, visibility: body?.visibility, list: [m] });
        return json(201, { ...await view(env, user), ...done });
      } catch (err) { return failed(err); }
    }
    const had = mine.find((x) => x.kind === m.kind && x.ref === m.ref);
    if (had && cleanName(body?.title)) {
      await env.DB.prepare('UPDATE media SET title = ? WHERE id = ?').bind(m.title, had.id).run();
      return json(200, { ...await view(env, user), renamed: true });
    }
    if (had) return json(400, { error: 'You already have that' });
    await saveMedia(env, { ...m, visibility: body.visibility || 'private' });
    return json(201, await view(env, user));
  }
  if (id === 'delete' && !action) {
    const ids = asList(body?.ids).filter((x) => typeof x === 'string').slice(0, MAX_MINE);
    if (!ids.length) return json(400, { error: 'Which videos?' });
    const { results } = await env.DB.prepare('SELECT id, kind, ref, owner_id FROM media WHERE owner_id = ? AND id IN (SELECT value FROM json_each(?))').bind(user.id, JSON.stringify(ids)).all();
    await removeItems(env, user.id, results.filter((m) => !isSource(m.kind)));
    return json(200, await view(env, user));
  }
  if (!MEDIA_ID.test(id) || (action && action !== 'delete' && action !== 'forget')) return json(404, { error: 'Not found' });
  const m = await env.DB.prepare(`SELECT m.* FROM media m WHERE m.id = ?2 AND ${listedFor('m', 'media')}`).bind(user.id, id).first();
  if (!m) return json(404, { error: 'That item isn’t there any more, or it’s private' });
  if (action === 'forget') {
    await forget(env, 'media', id, user);
    return json(200, await view(env, user));
  }
  if (action === 'delete') {
    if (m.owner_id !== user.id && user.role !== 'admin') return json(403, { error: 'Only whoever added it can remove it' });
    if (isSource(m.kind)) return json(400, { error: 'That’s a playlist: delete the playlist instead' });
    await removeItems(env, m.owner_id, [m]);
    return json(200, await view(env, user));
  }
  if (body?.title !== undefined) {
    if (m.owner_id !== user.id) return json(403, { error: 'Only whoever added it can rename it' });
    if (isSource(m.kind)) return json(400, { error: 'That’s a playlist: rename the playlist instead' });
    try {
      const title = cleanName(body.title) || cleanName(await ownName(env, m)) || 'Video';
      await env.DB.prepare('UPDATE media SET title = ? WHERE id = ?').bind(title, id).run();
    } catch (err) { return failed(err); }
    return json(200, await view(env, user));
  }
  if (m.owner_id !== user.id) return json(403, { error: 'Only whoever added it chooses who sees it' });
  if (!isLevel(body?.visibility)) return badLevel();
  const inLibrary = await env.DB.prepare('SELECT 1 FROM library_items WHERE media_id = ? LIMIT 1').bind(id).first();
  if (inLibrary) return json(400, { error: 'It’s in a playlist, so whoever sees the playlist sees it. Change the playlist instead' });
  await env.DB.prepare('UPDATE media SET visibility = ?, share_key = COALESCE(share_key, ?) WHERE id = ?').bind(body.visibility, newShareKey(), id).run();
  return json(200, await view(env, user));
}

//   POST /api/open               { key }   open an unlisted (or public) library or item by its link
// It stays on your pages from then on, until its owner makes it private.
export async function openByLink(env, req, user) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }
  const key = String(body?.key ?? '');
  const none = json(404, { error: 'That link doesn’t open anything any more. Its owner may have made it private' });
  if (!SHARE_KEY.test(key)) return none;
  let kind = 'library';
  let row = await env.DB.prepare('SELECT id, name, owner_id, visibility FROM libraries WHERE share_key = ?').bind(key).first();
  if (!row) {
    kind = 'media';
    row = await env.DB.prepare(`SELECT m.id, m.title AS name, m.owner_id, m.visibility FROM media m WHERE m.share_key = ? AND ${LOOSE}`).bind(key).first();
  }
  if (!canOpen(user, row)) return none;
  if (row.owner_id !== user.id) await remember(env, user, kind, row.id);
  return json(200, { kind, id: row.id, name: row.name, ...await view(env, user) });
}

// May this account ask about this Drive video? Only one it can see somewhere (a
// library, an item, or a library shared in a room it has been in), or one it
// has watched. Otherwise any account could look up any id with the site's key.
export async function canSeeDriveFilm(env, user, fileId) {
  const row = await env.DB.prepare(`SELECT 1 FROM media m
    WHERE ((m.kind = 'drive_file' AND m.ref = ?2)
      OR (m.kind = 'drive_folder' AND EXISTS (SELECT 1 FROM drive_folders d WHERE d.id = m.ref AND instr(d.files, ?3) > 0)))
    AND (${listedFor('m', 'media')} OR EXISTS (
      SELECT 1 FROM library_items li JOIN libraries l ON l.id = li.library_id
      WHERE li.media_id = m.id AND (${listedFor('l', 'library')} OR EXISTS (
        SELECT 1 FROM rooms r JOIN opened o ON o.kind = 'room' AND o.item_id = r.id AND o.user_id = ?1
        WHERE (r.visibility <> 'private' OR ${isAdded('r')}) AND NOT ${isBlocked('r')} AND (l.visibility <> 'private' OR l.owner_id = r.owner_id)
          AND l.id IN (SELECT value FROM json_each(r.libraries))))))
    LIMIT 1`).bind(user.id, fileId, `"${fileId}"`).first();
  if (row) return true;
  return Boolean(await env.DB.prepare('SELECT 1 FROM watch_progress WHERE user_id = ? AND media_key = ?').bind(user.id, `drive:${fileId}`).first());
}

// One item as films, shaped as the PC's Sang shapes them: { path, name, drive?,
// yt?, link?, playable, duration, thumb, in: [{ lib, rel, hidden, col?, colName? }] }.
// `col` groups the videos of one source; `n` is a video's place in a YouTube
// playlist. Stale folders are listed again
// after answering (waitUntil).
// Films hidden from a library are listed only for those who manage it (`all`).
async function itemMovies(env, ctx, m, lib, hidden, byKey, all = true) {
  const push = (key, film, where) => {
    if (!all && hidden.includes(key)) return;
    if (!byKey.has(key)) byKey.set(key, { ...film, in: [] });
    byKey.get(key).in.push({ ...where, hidden: hidden.includes(key) });
  };
  if (m.kind === 'drive_folder') {
    let f;
    try {
      const row = await env.DB.prepare('SELECT * FROM drive_folders WHERE id = ?').bind(m.ref).first();
      f = row ? { name: row.name, files: parse(row.files, []), at: row.listed_at } : await folder(env, m.ref);
    } catch { return; }
    if (Date.now() - f.at > STALE_MS) ctx?.waitUntil?.(folder(env, m.ref, { force: true }).catch(() => {}));
    for (const x of f.files) {
      const dot = x.name.lastIndexOf('.');
      push(`drive:${x.id}`, {
        path: `drive:${x.id}`, name: dot > 0 ? x.name.slice(0, dot) : x.name, drive: true,
        playable: DRIVE_PLAYABLE.test(x.name), duration: x.duration || 0, size: x.size, thumb: driveThumb(x.id),
      }, { lib, rel: x.rel, col: m.id, colName: f.name || m.title });
    }
  } else if (m.kind === 'youtube_playlist') {
    let p;
    try { p = await ytPlaylist(env, m.ref); } catch { return; }
    if (Date.now() - p.at > STALE_MS) ctx?.waitUntil?.(ytPlaylist(env, m.ref, { force: true }).catch(() => {}));
    p.videos.forEach((v, n) => push(`yt:${v.id}`, {
      path: `yt:${v.id}`, name: v.title, yt: true, playable: true, thumb: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    }, { lib, rel: `${String(n + 1).padStart(4, '0')} ${v.title.replaceAll('/', ' ')}`, col: m.id, colName: p.name, n }));
  } else if (m.kind === 'zip') {
    let z;
    try { z = await zipOf(env, m.ref); } catch { return; }
    if (Date.now() - z.at > ZIP_STALE) ctx?.waitUntil?.(zipOf(env, m.ref, { force: true }).catch(() => {}));
    for (const f of sorted(z.files)) {
      const ref = refOf(z, f);
      push(`url:${ref}`, { path: `url:${ref}`, name: titleOf(f.name), link: ref, playable: true, size: f.size, thumb: null }, { lib, rel: f.name, col: m.id, colName: z.name || m.title });
    }
  } else if (m.kind === 'drive_file') {
    push(`drive:${m.ref}`, {
      path: `drive:${m.ref}`, name: m.title, drive: true, playable: true, size: m.info?.size, thumb: driveThumb(m.ref),
    }, { lib, rel: m.title, item: m.id });
  } else if (m.kind === 'youtube') {
    push(`yt:${m.ref}`, {
      path: `yt:${m.ref}`, name: m.title, yt: true, playable: true, thumb: `https://i.ytimg.com/vi/${m.ref}/mqdefault.jpg`,
    }, { lib, rel: m.title, item: m.id });
  } else {
    push(`url:${m.ref}`, { path: `url:${m.ref}`, name: m.title, link: m.ref, playable: true, thumb: null }, { lib, rel: m.title, item: m.id });
  }
}

// The films this account can see: in one library, in a room (which it may open:
// the caller checks), or everywhere. "@mine" is its own media in no library,
// "@shared" other people's.
export async function libraryMovies(env, ctx, user, { room = null, library = null } = {}) {
  const libs = (await (room ? librariesInRoom(env, room, user) : visibleLibraries(env, user))).filter((l) => !library || l.id === library);
  const byKey = new Map();
  for (const l of libs) for (const m of l.items) await itemMovies(env, ctx, m, l.id, l.hidden, byKey, manages(user, l));
  if (!library && !(room && roomLibraries(room))) {
    for (const m of await looseMedia(env, user)) await itemMovies(env, ctx, m, '@mine', [], byKey);
    for (const m of await sharedMedia(env, user)) await itemMovies(env, ctx, m, '@shared', [], byKey);
  }
  return { libraries: libs.map((l) => ({ id: l.id, name: l.name, sources: l.items.length })), movies: [...byKey.values()] };
}

// How many there are, for the admin page.
export async function mediaCounts(env) {
  const lib = await env.DB.prepare('SELECT COUNT(*) AS n FROM libraries').first().catch(() => ({ n: 0 }));
  const med = await env.DB.prepare('SELECT COUNT(*) AS n FROM media').first().catch(() => ({ n: 0 }));
  return { libraries: Number(lib?.n || 0), media: Number(med?.n || 0) };
}

// The libraries a room's owner chose: null when they never did, and possibly none.
export const roomLibraries = (row) => {
  const list = row?.libraries ? parse(row.libraries, null) : null;
  return Array.isArray(list) ? list.filter((l) => typeof l === 'string' && LIB_ID.test(l)) : null;
};

const playKeyOf = (kind, ref) => `${{ youtube: 'yt', drive_file: 'drive' }[kind] || 'url'}:${ref}`;

function parseVideoKey(key) {
  if (typeof key !== 'string' || !key) return null;
  const yt = /^yt:([\w-]{11})$/.exec(key);
  if (yt) return { kind: 'youtube', ref: yt[1] };
  const gd = /^drive:([\w-]{20,})$/.exec(key);
  if (gd) return { kind: 'drive_file', ref: gd[1] };
  const urlMatch = /^url:(https?:\/\/.+)$/s.exec(key);
  if (urlMatch && urlMatch[1].length <= 2000) {
    try {
      const u = new URL(urlMatch[1]);
      if (u.protocol === 'https:' || u.protocol === 'http:') return { kind: 'link', ref: urlMatch[1] };
    } catch { return null; }
  }
  return null;
}

// Find a video inside playlists whose source follows a Drive folder, YouTube playlist, or zip.
async function findInFollowedSources(env, user, kind, ref, { ownedOnly = false } = {}) {
  const where = ownedOnly ? 'l.owner_id = ?1' : listedFor('l', 'library', 1);
  if (kind === 'drive_file') {
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT l.id AS lib_id, d.files FROM libraries l
       JOIN library_items li ON li.library_id = l.id
       JOIN media m ON m.id = li.media_id AND m.kind = 'drive_folder'
       JOIN drive_folders d ON d.id = m.ref
       WHERE ${where} AND instr(d.files, ?2) > 0`,
    ).bind(user.id, `"${ref}"`).all();
    let title = null;
    let info = {};
    const lists = [];
    for (const r of results || []) {
      const files = parse(r.files, []);
      const hit = files.find((f) => f.id === ref);
      if (!hit) continue;
      lists.push(r.lib_id);
      if (!title) {
        title = String(hit.name || 'Drive video').replace(/\.[a-z0-9]{2,4}$/i, '');
        info = { size: hit.size, version: hit.version, file: hit.name };
      }
    }
    return lists.length ? { title, info, lists } : null;
  }
  if (kind === 'youtube') {
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT l.id AS lib_id, y.videos FROM libraries l
       JOIN library_items li ON li.library_id = l.id
       JOIN media m ON m.id = li.media_id AND m.kind = 'youtube_playlist'
       JOIN youtube_playlists y ON y.id = m.ref
       WHERE ${where} AND instr(y.videos, ?2) > 0`,
    ).bind(user.id, `"${ref}"`).all();
    let title = null;
    const lists = [];
    for (const r of results || []) {
      const videos = parse(r.videos, []);
      const hit = videos.find((v) => v.id === ref);
      if (!hit) continue;
      lists.push(r.lib_id);
      if (!title) title = hit.title || 'YouTube video';
    }
    return lists.length ? { title, info: {}, lists } : null;
  }
  if (kind === 'link') {
    const entry = parseZipEntry(ref);
    if (!entry) return null;
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT l.id AS lib_id, z.files FROM libraries l
       JOIN library_items li ON li.library_id = l.id
       JOIN media m ON m.id = li.media_id AND m.kind = 'zip'
       JOIN zips z ON z.url = m.ref
       WHERE ${where} AND z.id = ?2`,
    ).bind(user.id, entry.id).all();
    let title = null;
    const lists = [];
    for (const r of results || []) {
      const files = parse(r.files, []);
      const hit = files.find((f) => Number(f.n) === entry.n);
      if (!hit) continue;
      lists.push(r.lib_id);
      if (!title) title = titleOf(hit.name);
    }
    return lists.length ? { title, info: {}, lists } : null;
  }
  return null;
}

// Materialize a private media row for a video key only when the user already
// owns it or it sits inside a followed playlist owned by the user.
export async function ensureOwnedMedia(env, user, videoIdParam) {
  if (!user) return null;
  const decoded = decodeVideoKey(videoIdParam);
  const parsed = decoded ? parseVideoKey(decoded) : null;
  if (!parsed) return null;
  const existing = await env.DB.prepare(
    'SELECT * FROM media WHERE owner_id = ? AND kind = ? AND ref = ? ORDER BY created_at LIMIT 1',
  ).bind(user.id, parsed.kind, parsed.ref).first();
  if (existing) return existing;
  const inOwned = await findInFollowedSources(env, user, parsed.kind, parsed.ref, { ownedOnly: true });
  if (!inOwned) return null;
  const id = await saveMedia(env, {
    id: newMediaId(),
    owner: user.id,
    kind: parsed.kind,
    ref: parsed.ref,
    title: inOwned.title || 'Video',
    info: inOwned.info || {},
    visibility: 'private',
    key: newShareKey(),
  });
  return env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(id).first();
}

//   GET /api/video?id=<mediaId | k~base64url(key)>
// Centralized Video details & management endpoint on the hosted Sang.
// Never triggers a copy on open; enforces mediaVisibleFor / listedFor access checks.
export async function videoApi(env, req, user, url) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
  const idParam = String(url.searchParams.get('id') || '');
  if (!idParam) return json(400, { error: 'Which video?' });

  let m = null;
  let kind = null;
  let ref = null;
  let fallbackTitle = null;
  let sourceLists = [];
  let responseId = idParam;

  if (idParam.startsWith('k~')) {
    const decoded = decodeVideoKey(idParam);
    const parsed = decoded ? parseVideoKey(decoded) : null;
    if (!parsed) return json(404, { error: 'That video isn’t there any more, or it’s private' });
    kind = parsed.kind;
    ref = parsed.ref;
    m = await env.DB.prepare(
      `SELECT m.*, u.username AS owner_name FROM media m JOIN users u ON u.id = m.owner_id
       WHERE m.owner_id = ?1 AND m.kind = ?2 AND m.ref = ?3 ORDER BY m.created_at LIMIT 1`,
    ).bind(user.id, kind, ref).first();
    if (!m) {
      m = await env.DB.prepare(
        `SELECT m.*, u.username AS owner_name FROM media m JOIN users u ON u.id = m.owner_id
         WHERE m.kind = ?2 AND m.ref = ?3 AND ${mediaVisibleFor('m', 1)} ORDER BY m.created_at LIMIT 1`,
      ).bind(user.id, kind, ref).first();
    }
    if (m) {
      responseId = m.id;
    } else {
      const fromSource = await findInFollowedSources(env, user, kind, ref);
      if (fromSource) {
        fallbackTitle = fromSource.title;
        sourceLists = fromSource.lists;
      } else {
        const wpRow = await env.DB.prepare(
          'SELECT title FROM watch_progress WHERE user_id = ? AND media_key = ?',
        ).bind(user.id, playKeyOf(kind, ref)).first();
        if (!wpRow) return json(404, { error: 'That video isn’t there any more, or it’s private' });
        fallbackTitle = wpRow.title || 'Video';
      }
    }
  } else {
    if (!MEDIA_ID.test(idParam)) return json(404, { error: 'That video isn’t there any more, or it’s private' });
    m = await env.DB.prepare(
      `SELECT m.*, u.username AS owner_name FROM media m JOIN users u ON u.id = m.owner_id
       WHERE m.id = ?2 AND ${mediaVisibleFor('m', 1)}`,
    ).bind(user.id, idParam).first();
    if (!m || isSource(m.kind)) return json(404, { error: 'That video isn’t there any more, or it’s private' });
    kind = m.kind;
    ref = m.ref;
    responseId = m.id;
  }

  const key = playKeyOf(kind, ref);
  const owned = m ? m.owner_id === user.id : Boolean(await findInFollowedSources(env, user, kind, ref, { ownedOnly: true }));

  // Visible playlists containing this video directly or via followed source.
  const directLists = (await env.DB.prepare(
    `SELECT DISTINCT l.id FROM libraries l
     JOIN library_items li ON li.library_id = l.id
     JOIN media m ON m.id = li.media_id
     WHERE m.kind = ?2 AND m.ref = ?3 AND ${listedFor('l', 'library', 1)}`,
  ).bind(user.id, kind, ref).all()).results.map((r) => r.id);
  const followed = sourceLists.length ? { lists: sourceLists } : await findInFollowedSources(env, user, kind, ref);
  const lists = [...new Set([...directLists, ...(followed?.lists || [])])];
  const inPlaylist = m
    ? Boolean(await env.DB.prepare('SELECT 1 FROM library_items WHERE media_id = ? LIMIT 1').bind(m.id).first())
    : false;

  const wp = await env.DB.prepare(
    'SELECT position AS pos, duration FROM watch_progress WHERE user_id = ? AND media_key = ?',
  ).bind(user.id, key).first().catch(() => null);
  const pos = Number(wp?.pos) || 0;
  const duration = Number(wp?.duration) || 0;
  const watched = duration > 0 && pos / duration >= 0.9;

  const isZip = kind === 'link' && Boolean(parseZipEntry(ref));
  const copyEnabled = copiesOn(env);
  const copyRow = copyEnabled && (kind === 'drive_file' || (kind === 'link' && (!isZip || await canSeeZipFilm(env, user, ref))))
    ? await copyFor(env, kind, ref).catch(() => null)
    : null;
  const audioTracks = m ? await tracksForMedia(env, m.id, { canDelete: m.owner_id === user.id }) : [];
  const viewUrl = isZip
    ? undefined
    : kind === 'youtube'
      ? `https://www.youtube.com/watch?v=${ref}`
      : kind === 'drive_file'
        ? `https://drive.google.com/file/d/${ref}/view`
        : ref;
  const thumb = kind === 'youtube'
    ? `https://i.ytimg.com/vi/${ref}/mqdefault.jpg`
    : kind === 'drive_file'
      ? driveThumb(ref)
      : null;

  return json(200, {
    id: responseId,
    ...(m ? { mediaId: m.id } : {}),
    key,
    type: TYPE[kind] || 'link',
    name: m?.title || fallbackTitle || 'Video',
    ...(viewUrl ? { url: viewUrl } : {}),
    ...(isZip ? { isZip: true } : {}),
    thumb,
    owned,
    canRename: Boolean(m && m.owner_id === user.id),
    canManageAudio: owned,
    audioStorage: audioStorageOn(env),
    ...(m ? sharing(user, mediaRow(m)) : {}),
    lists,
    inPlaylist,
    watched,
    pos,
    duration,
    ...(m && m.fails >= FAILING ? { failing: true } : {}),
    ...(copyRow ? { copy: copyView(copyRow) } : {}),
    copiesEnabled: copyEnabled,
    audioTracks,
  });
}
