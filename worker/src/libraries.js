// Libraries and media on the hosted Sang.
//
// A media item is a shared Drive folder (a collection of videos), one Drive
// video, a YouTube video or a plain video link. A library is a name over media
// items in order; one item can sit in several libraries. An item in no library
// is one of "Your media". Signed-in people make libraries; whoever made one (or
// the admin, for one the admin can see) changes or deletes it.
//
// Libraries and items are private, unlisted or public (./access.js). An item in
// a library is seen by whoever sees that library, so only items in no library
// have a level of their own. A room uses the libraries its owner chose: private
// ones of the owner's own are shared with whoever is in the room. A room with
// none chosen shares nothing: each person there sees their own.
//
// What's in a Drive folder is kept in D1 (drive_folders) and listed again when
// it's over half an hour old.
import {
  listDriveFolder, lookUpDrive, lookUpYouTube, parseMediaLink, linkTitle, driveThumb,
  DRIVE_PLAYABLE, DriveError, YouTubeError,
} from '../../sources.js';
import { canOpen, forget, isLevel, listedFor, newShareKey, remember, SHARE_KEY } from './access.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const STALE_MS = 30 * 60_000;
const LIB_ID = /^[a-z0-9-]{1,40}$/;
const MEDIA_ID = /^[\w-]{1,64}$/;
const MAX_ITEMS = 100;
const MAX_MINE = 200;
const MAX_LIBRARIES = 100;
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const TYPE = { drive_folder: 'drive', drive_file: 'driveFile', youtube: 'youtube', link: 'link' };
class MediaError extends Error {}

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
  visibility: m.visibility, key: m.share_key, by: m.owner_name,
});
const LOOSE = 'NOT EXISTS (SELECT 1 FROM library_items li WHERE li.media_id = m.id)';

// Items this person added that are in no library.
async function myMedia(env, user) {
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
    `SELECT m.*, u.username AS owner_name FROM media m JOIN users u ON u.id = m.owner_id WHERE m.owner_id <> ?1 AND ${listedFor('m', 'media')} AND ${LOOSE} ORDER BY m.created_at DESC LIMIT ${MAX_MINE}`,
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
const referer = (env) => `${env.SANG_PUBLIC_URL || 'https://localhost'}/`;
const knownFolder = async (env, id) => {
  const row = await env.DB.prepare('SELECT name, listed_at, files FROM drive_folders WHERE id = ?').bind(id).first();
  return row ? { name: row.name, at: row.listed_at, count: parse(row.files, []).length } : null;
};

// How a page sees one item.
async function itemView(env, m) {
  const base = { key: m.id, mediaId: m.id, type: TYPE[m.kind] || 'link', kind: m.kind, id: m.ref, ref: m.ref, name: m.title };
  if (m.kind === 'drive_folder') {
    const f = await knownFolder(env, m.ref);
    return { ...base, name: f?.name || m.title, count: f ? f.count : null, at: f?.at || null, url: `https://drive.google.com/drive/folders/${m.ref}` };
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
  const libs = await visibleLibraries(env, user);
  const items = (list) => Promise.all(list.map(async (m) => ({ ...await itemView(env, m), ...sharing(user, m) })));
  return {
    canManage: Boolean(user),
    onPC: false,
    driveKey: Boolean(env.SANG_DRIVE_KEY),
    folders: [],
    libraries: await Promise.all(libs.map(async (l) => {
      const its = await Promise.all(l.items.map((m) => itemView(env, m)));
      return { id: l.id, name: l.name, hidden: manages(user, l) ? l.hidden : [], mine: manages(user, l), ...sharing(user, l), items: its, sources: its };
    })),
    media: await items(await myMedia(env, user)),
    shared: await items(await sharedMedia(env, user)),
  };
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
  if (!found) throw new MediaError('Paste a Google Drive, YouTube or video link');
  const custom = typeof input?.title === 'string' ? input.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  let title = custom;
  let info = {};
  if (found.kind === 'drive_folder') {
    // Asked of Drive now, not read from what someone else's library listed before:
    // a folder no longer shared mustn't open for a new person from our copy.
    const listed = await folder(env, found.ref, { force: true, strict: true });
    title = custom || listed.name;
  } else if (found.kind === 'drive_file') {
    if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive links need the site’s Drive API key (SANG_DRIVE_KEY).');
    const f = await lookUpDrive(found.ref, env.SANG_DRIVE_KEY, referer(env), env.SANG_DRIVE_API || undefined);
    title = custom || f.name.replace(/\.[a-z0-9]{2,4}$/i, '');
    info = { size: f.size, version: f.version, file: f.name };
  } else if (found.kind === 'youtube') {
    title = custom || await lookUpYouTube(found.ref);
  } else {
    title = custom || linkTitle(found.ref);
  }
  return { id: crypto.randomUUID().replace(/-/g, '').slice(0, 16), owner: user.id, kind: found.kind, ref: found.ref, title: title || 'Video', info, visibility: 'private', key: newShareKey() };
}

async function saveMedia(env, m) {
  await env.DB.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(m.id, m.owner, m.kind, m.ref, m.title, JSON.stringify(m.info || {}), Date.now(), m.visibility || 'private', m.key || newShareKey()).run();
}

// In a library an item follows the library: any level of its own ends here, so
// a public link can't be left open behind a private library.
async function addToLibrary(env, libId, mediaId) {
  const { n } = await env.DB.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM library_items WHERE library_id = ?').bind(libId).first();
  await env.DB.prepare('INSERT INTO library_items (library_id, media_id, position, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(libId, mediaId, n, Date.now()).run();
  await env.DB.prepare("UPDATE media SET visibility = 'private' WHERE id = ? AND visibility <> 'private'").bind(mediaId).run();
  await forget(env, 'media', mediaId);
}

// Media whose last library was left again: delete it unless someone keeps it
// as their own (kept private items are only those never put in a library).
async function dropOrphans(env, ids) {
  for (const id of ids) {
    const used = await env.DB.prepare('SELECT 1 FROM library_items WHERE media_id = ? LIMIT 1').bind(id).first();
    if (used) continue;
    await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
    await forget(env, 'media', id);
  }
}

const failed = (err) => {
  const known = err instanceof DriveError || err instanceof YouTubeError || err instanceof MediaError;
  return json(400, { error: known ? err.message : 'That didn’t work' });
};

const GONE = 'There’s no library by that name, or it’s private';
const badLevel = () => json(400, { error: 'Say who can see it: public, unlisted or private' });

// The rooms that use a library.
async function roomsUsing(env, id) {
  const { results } = await env.DB.prepare('SELECT id, name, libraries, active_people FROM rooms WHERE libraries IS NOT NULL').all();
  return results.filter((r) => (roomLibraries(r) || []).includes(id));
}

//   GET  /api/libraries                what you can see (signed in)
//   POST /api/libraries                { name, add?, sources?, visibility? }
//   POST /api/libraries/<id>           { name?, add?, remove?, move?, hide?, show? }   its maker or the admin
//                                      { visibility }   its maker only
//   POST /api/libraries/<id>/refresh
//   POST /api/libraries/<id>/delete
//   POST /api/libraries/<id>/forget    someone else's unlisted one, off your list
// `add` is a pasted link ({ link, title? }) or one of your own items ({ media: id }).
// `nudge(rooms)` tells rooms with people in them that their libraries changed.
export async function librariesApi(env, req, user, id, action, nudge = async () => {}) {
  if (!user) return json(401, { error: 'Sign in to manage libraries' });
  if (req.method === 'GET' && !id) return json(200, await view(env, user));
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }

  if (!id) {
    const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the library a name' });
    if (body.visibility !== undefined && !isLevel(body.visibility)) return badLevel();
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM libraries WHERE owner_id = ?').bind(user.id).first();
    if (n >= MAX_LIBRARIES) return json(400, { error: 'That’s a lot of libraries: delete one first' });
    const adds = [...(Array.isArray(body.sources) ? body.sources : []), ...(body.add ? [body.add] : [])];
    if (adds.length > MAX_ITEMS) return json(400, { error: `A library holds up to ${MAX_ITEMS} items` });
    const made = [];
    try { for (const a of adds) made.push(await newMedia(env, user, a)); } catch (err) { return failed(err); }
    // Random, so an id is never used twice and says nothing about other people's libraries.
    const lid = `${slug(name) || 'library'}-${newShareKey().slice(0, 8)}`;
    await env.DB.prepare('INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at, visibility, share_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(lid, name, user.id, '[]', '[]', Date.now(), body.visibility || 'private', newShareKey()).run();
    for (const m of made) { await saveMedia(env, m); await addToLibrary(env, lid, m.id); }
    return json(201, await view(env, user));
  }

  if (!LIB_ID.test(id)) return json(404, { error: GONE });
  // One you can't see answers as if it weren't there.
  const [lib] = await librariesWhere(env, `l.id = ?2 AND ${listedFor('l', 'library')}`, user.id, id);
  if (!lib) return json(404, { error: GONE });
  if (action === 'forget') {
    await forget(env, 'library', id, user);
    return json(200, await view(env, user));
  }
  if (!manages(user, lib)) return json(403, { error: 'Only whoever made the library can change it' });

  if (action === 'delete') {
    const ids = lib.items.map((m) => m.id);
    await env.DB.prepare('DELETE FROM library_items WHERE library_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM libraries WHERE id = ?').bind(id).run();
    await dropOrphans(env, ids);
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
      for (const m of lib.items.filter((x) => x.kind === 'drive_folder')) await folder(env, m.ref, { force: true });
    } catch (err) { return json(502, { error: err.message }); }
    return json(200, await view(env, user));
  }
  if (action) return json(404, { error: 'Not found' });

  if (body.visibility !== undefined) {
    if (user.id !== lib.owner) return json(403, { error: 'Only whoever made the library chooses who sees it' });
    if (!isLevel(body.visibility)) return badLevel();
    await env.DB.prepare('UPDATE libraries SET visibility = ?, share_key = COALESCE(share_key, ?) WHERE id = ?').bind(body.visibility, newShareKey(), id).run();
    await nudge(await roomsUsing(env, id));
  }

  let { name, hidden } = lib;
  if (body.name !== undefined) {
    name = String(body.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the library a name' });
  }
  // Replacing every item at once (older pages send their Drive folders this way).
  if (Array.isArray(body.sources)) {
    if (body.sources.length > MAX_ITEMS) return json(400, { error: `A library holds up to ${MAX_ITEMS} items` });
    const made = [];
    try { for (const s of body.sources) made.push(await newMedia(env, user, s)); } catch (err) { return failed(err); }
    const old = lib.items.map((m) => m.id);
    await env.DB.prepare('DELETE FROM library_items WHERE library_id = ?').bind(id).run();
    for (const m of made) { await saveMedia(env, m); await addToLibrary(env, id, m.id); }
    await dropOrphans(env, old);
  }
  if (body.add) {
    if (lib.items.length >= MAX_ITEMS) return json(400, { error: `A library holds up to ${MAX_ITEMS} items` });
    if (typeof body.add?.media === 'string') {
      const m = MEDIA_ID.test(body.add.media) ? await env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(body.add.media).first() : null;
      if (!m || m.owner_id !== user.id) return json(404, { error: 'That item isn’t yours to add' });
      await addToLibrary(env, id, m.id);
    } else {
      let m;
      try { m = await newMedia(env, user, body.add); } catch (err) { return failed(err); }
      const dup = lib.items.find((x) => x.kind === m.kind && x.ref === m.ref);
      if (dup) return json(400, { error: 'That’s already in this library' });
      await saveMedia(env, m);
      await addToLibrary(env, id, m.id);
    }
  }
  if (typeof body.remove === 'string' && lib.items.some((m) => m.id === body.remove)) {
    await env.DB.prepare('DELETE FROM library_items WHERE library_id = ? AND media_id = ?').bind(id, body.remove).run();
    await dropOrphans(env, [body.remove]);
  }
  if (body.move && typeof body.move.media === 'string' && Number.isInteger(body.move.to)) {
    const order = lib.items.map((m) => m.id).filter((x) => x !== body.move.media);
    if (order.length !== lib.items.length) {
      order.splice(Math.max(0, Math.min(order.length, body.move.to)), 0, body.move.media);
      for (let i = 0; i < order.length; i++) {
        await env.DB.prepare('UPDATE library_items SET position = ? WHERE library_id = ? AND media_id = ?').bind(i, id, order[i]).run();
      }
    }
  }
  const names = (v) => [].concat(v ?? []).filter((h) => typeof h === 'string' && h.length <= 2100).slice(0, 500);
  if (body.hide !== undefined) hidden = [...new Set([...hidden, ...names(body.hide)])].slice(0, 2000);
  if (body.show !== undefined) hidden = hidden.filter((h) => !names(body.show).includes(h));
  await env.DB.prepare('UPDATE libraries SET name = ?, hidden = ? WHERE id = ?').bind(name, JSON.stringify(hidden), id).run();
  return json(200, await view(env, user));
}

//   POST /api/media              { link, title?, visibility? }   one of your own (in no library)
//   POST /api/media/<id>         { visibility }   who sees your own item (in no library)
//   POST /api/media/<id>/delete  your own item, from everywhere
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
    if (mine.length >= MAX_MINE) return json(400, { error: 'That’s a lot of media: remove some first' });
    let m;
    try { m = await newMedia(env, user, body); } catch (err) { return failed(err); }
    if (mine.some((x) => x.kind === m.kind && x.ref === m.ref)) return json(400, { error: 'You already have that' });
    await saveMedia(env, { ...m, visibility: body.visibility || 'private' });
    return json(201, await view(env, user));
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
    await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
    await forget(env, 'media', id);
    return json(200, await view(env, user));
  }
  if (m.owner_id !== user.id) return json(403, { error: 'Only whoever added it chooses who sees it' });
  if (!isLevel(body?.visibility)) return badLevel();
  const inLibrary = await env.DB.prepare('SELECT 1 FROM library_items WHERE media_id = ? LIMIT 1').bind(id).first();
  if (inLibrary) return json(400, { error: 'It’s in a library, so whoever sees the library sees it. Change the library instead' });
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
        WHERE r.visibility <> 'private' AND (l.visibility <> 'private' OR l.owner_id = r.owner_id)
          AND l.id IN (SELECT value FROM json_each(r.libraries))))))
    LIMIT 1`).bind(user.id, fileId, `"${fileId}"`).first();
  if (row) return true;
  return Boolean(await env.DB.prepare('SELECT 1 FROM watch_progress WHERE user_id = ? AND media_key = ?').bind(user.id, `drive:${fileId}`).first());
}

// One item as films, shaped as the PC's Sang shapes them: { path, name, drive?,
// yt?, link?, playable, duration, thumb, in: [{ lib, rel, hidden, col?, colName? }] }.
// `col` groups the videos of one Drive folder. Stale folders are listed again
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
    for (const m of await myMedia(env, user)) await itemMovies(env, ctx, m, '@mine', [], byKey);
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
