// Libraries and media on the hosted Sang.
//
// A media item is a shared Drive folder (a collection of videos), one Drive
// video, a YouTube video or a plain video link. A library is a name over media
// items in order; one item can sit in several libraries. An item in no library
// is private to whoever added it ("Your media"). Signed-in people make
// libraries; whoever made one (or the admin) changes or deletes it. Each room
// uses some libraries, or all of them.
//
// What's in a Drive folder is kept in D1 (drive_folders) and listed again when
// it's over half an hour old.
import {
  listDriveFolder, lookUpDrive, lookUpYouTube, parseMediaLink, linkTitle, driveThumb,
  DRIVE_PLAYABLE, DriveError, YouTubeError,
} from '../../sources.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const STALE_MS = 30 * 60_000;
const LIB_ID = /^[a-z0-9-]{1,40}$/;
const MEDIA_ID = /^[\w-]{1,64}$/;
const MAX_ITEMS = 100;
const MAX_MINE = 200;
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const TYPE = { drive_folder: 'drive', drive_file: 'driveFile', youtube: 'youtube', link: 'link' };
class MediaError extends Error {}

async function allLibraries(env) {
  const { results } = await env.DB.prepare('SELECT * FROM libraries ORDER BY created_at').all();
  const { results: rows } = await env.DB.prepare(
    'SELECT li.library_id, li.position, m.* FROM library_items li JOIN media m ON m.id = li.media_id ORDER BY li.library_id, li.position, li.added_at',
  ).all();
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    owner: r.owner_id,
    hidden: parse(r.hidden, []),
    items: rows.filter((x) => x.library_id === r.id).map(mediaRow),
  }));
}

const mediaRow = (m) => ({ id: m.id, owner: m.owner_id, kind: m.kind, ref: m.ref, title: m.title, info: parse(m.info, {}), created: m.created_at });

// Items this person added that are in no library.
async function myMedia(env, user) {
  if (!user) return [];
  const { results } = await env.DB.prepare(
    'SELECT m.* FROM media m WHERE m.owner_id = ? AND NOT EXISTS (SELECT 1 FROM library_items li WHERE li.media_id = m.id) ORDER BY m.created_at DESC',
  ).bind(user.id).all();
  return results.map(mediaRow);
}

// A Drive folder's list: from D1, or from Drive (and kept) when missing or `force`.
async function folder(env, id, { force = false } = {}) {
  const row = await env.DB.prepare('SELECT * FROM drive_folders WHERE id = ?').bind(id).first();
  if (row && !force) return { name: row.name, files: parse(row.files, []), at: row.listed_at };
  if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive folders need the site’s Drive API key (SANG_DRIVE_KEY).');
  let found;
  try {
    found = await listDriveFolder(id, env.SANG_DRIVE_KEY, referer(env), { api: env.SANG_DRIVE_API || undefined, maxFiles: 2000 });
  } catch (err) {
    if (err instanceof DriveError) throw err;
    if (row) return { name: row.name, files: parse(row.files, []), at: row.listed_at };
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

async function view(env, user) {
  const libs = await allLibraries(env);
  return {
    canManage: Boolean(user),
    onPC: false,
    driveKey: Boolean(env.SANG_DRIVE_KEY),
    folders: [],
    libraries: await Promise.all(libs.map(async (l) => {
      const items = await Promise.all(l.items.map((m) => itemView(env, m)));
      return { id: l.id, name: l.name, hidden: l.hidden, mine: Boolean(user && (user.id === l.owner || user.role === 'admin')), items, sources: items };
    })),
    media: await Promise.all((await myMedia(env, user)).map((m) => itemView(env, m))),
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
    title = custom || (await folder(env, found.ref)).name;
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
  return { id: crypto.randomUUID().replace(/-/g, '').slice(0, 16), owner: user.id, kind: found.kind, ref: found.ref, title: title || 'Video', info };
}

async function saveMedia(env, m) {
  await env.DB.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(m.id, m.owner, m.kind, m.ref, m.title, JSON.stringify(m.info || {}), Date.now()).run();
}

async function addToLibrary(env, libId, mediaId) {
  const { n } = await env.DB.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM library_items WHERE library_id = ?').bind(libId).first();
  await env.DB.prepare('INSERT INTO library_items (library_id, media_id, position, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(libId, mediaId, n, Date.now()).run();
}

// Media whose last library was left again: delete it unless someone keeps it
// as their own (kept private items are only those never put in a library).
async function dropOrphans(env, ids) {
  for (const id of ids) {
    const used = await env.DB.prepare('SELECT 1 FROM library_items WHERE media_id = ? LIMIT 1').bind(id).first();
    if (!used) await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
  }
}

const failed = (err) => {
  const known = err instanceof DriveError || err instanceof YouTubeError || err instanceof MediaError;
  return json(400, { error: known ? err.message : 'That didn’t work' });
};

//   GET  /api/libraries                (signed in)
//   POST /api/libraries                { name, add?, sources? }
//   POST /api/libraries/<id>           { name?, add?, remove?, move?, hide?, show? }   its maker or the admin
//   POST /api/libraries/<id>/refresh
//   POST /api/libraries/<id>/delete
// `add` is a pasted link ({ link, title? }) or one of your own items ({ media: id }).
export async function librariesApi(env, req, user, id, action) {
  if (!user) return json(401, { error: 'Sign in to manage libraries' });
  if (req.method === 'GET' && !id) return json(200, await view(env, user));
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }

  if (!id) {
    const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the library a name' });
    const libs = await allLibraries(env);
    if (libs.length >= 100) return json(400, { error: 'That’s a lot of libraries: delete one first' });
    const adds = [...(Array.isArray(body.sources) ? body.sources : []), ...(body.add ? [body.add] : [])];
    if (adds.length > MAX_ITEMS) return json(400, { error: `A library holds up to ${MAX_ITEMS} items` });
    const made = [];
    try { for (const a of adds) made.push(await newMedia(env, user, a)); } catch (err) { return failed(err); }
    const base = slug(name) || 'library';
    let lid = base, n = 2;
    while (libs.some((l) => l.id === lid)) lid = `${base}-${n++}`;
    await env.DB.prepare('INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(lid, name, user.id, '[]', '[]', Date.now()).run();
    for (const m of made) { await saveMedia(env, m); await addToLibrary(env, lid, m.id); }
    return json(201, await view(env, user));
  }

  if (!LIB_ID.test(id)) return json(404, { error: 'There’s no library by that name' });
  const lib = (await allLibraries(env)).find((l) => l.id === id);
  if (!lib) return json(404, { error: 'There’s no library by that name any more' });
  if (user.id !== lib.owner && user.role !== 'admin') return json(403, { error: 'Only whoever made the library can change it' });

  if (action === 'delete') {
    const ids = lib.items.map((m) => m.id);
    await env.DB.prepare('DELETE FROM library_items WHERE library_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM libraries WHERE id = ?').bind(id).run();
    await dropOrphans(env, ids);
    // Out of the rooms that used it.
    const { results } = await env.DB.prepare('SELECT id, libraries FROM rooms WHERE libraries IS NOT NULL').all();
    for (const r of results) {
      const list = parse(r.libraries, null);
      if (!Array.isArray(list) || !list.includes(id)) continue;
      const left = list.filter((l) => l !== id);
      await env.DB.prepare('UPDATE rooms SET libraries = ? WHERE id = ?').bind(left.length ? JSON.stringify(left) : null, r.id).run();
    }
    return json(200, await view(env, user));
  }
  if (action === 'refresh') {
    try {
      for (const m of lib.items.filter((x) => x.kind === 'drive_folder')) await folder(env, m.ref, { force: true });
    } catch (err) { return json(502, { error: err.message }); }
    return json(200, await view(env, user));
  }
  if (action) return json(404, { error: 'Not found' });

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
      if (!m || (m.owner_id !== user.id && user.role !== 'admin')) return json(404, { error: 'That item isn’t yours to add' });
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

//   POST /api/media              { link, title? }   one of your own (in no library)
//   POST /api/media/<id>/delete  your own item, from everywhere
export async function mediaApi(env, req, user, id, action) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (req.method === 'GET' && !id) return json(200, { media: await Promise.all((await myMedia(env, user)).map((m) => itemView(env, m))) });
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }
  if (!id) {
    const mine = await myMedia(env, user);
    if (mine.length >= MAX_MINE) return json(400, { error: 'That’s a lot of media: remove some first' });
    let m;
    try { m = await newMedia(env, user, body); } catch (err) { return failed(err); }
    if (mine.some((x) => x.kind === m.kind && x.ref === m.ref)) return json(400, { error: 'You already have that' });
    await saveMedia(env, m);
    return json(201, await view(env, user));
  }
  if (!MEDIA_ID.test(id) || action !== 'delete') return json(404, { error: 'Not found' });
  const m = await env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(id).first();
  if (!m) return json(404, { error: 'That item isn’t there any more' });
  if (m.owner_id !== user.id && user.role !== 'admin') return json(403, { error: 'Only whoever added it can remove it' });
  await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
  return json(200, await view(env, user));
}

// One item as films, shaped as the PC's Sang shapes them: { path, name, drive?,
// yt?, link?, playable, duration, thumb, in: [{ lib, rel, hidden, col?, colName? }] }.
// `col` groups the videos of one Drive folder. Stale folders are listed again
// after answering (waitUntil).
async function itemMovies(env, ctx, m, lib, hidden, byKey) {
  const push = (key, film, where) => {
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

// The films in the libraries asked for (all when null), plus this person's
// own media (lib "@mine") when every library is asked for.
export async function libraryMovies(env, ctx, only, user = null) {
  const all = await allLibraries(env);
  const libs = all.filter((l) => !only || only.includes(l.id));
  const byKey = new Map();
  for (const l of libs) for (const m of l.items) await itemMovies(env, ctx, m, l.id, l.hidden, byKey);
  if (!only && user) for (const m of await myMedia(env, user)) await itemMovies(env, ctx, m, '@mine', [], byKey);
  return { libraries: all.map((l) => ({ id: l.id, name: l.name, sources: l.items.length })), movies: [...byKey.values()] };
}

// How many there are, for the admin page.
export async function mediaCounts(env) {
  const lib = await env.DB.prepare('SELECT COUNT(*) AS n FROM libraries').first().catch(() => ({ n: 0 }));
  const med = await env.DB.prepare('SELECT COUNT(*) AS n FROM media').first().catch(() => ({ n: 0 }));
  return { libraries: Number(lib?.n || 0), media: Number(med?.n || 0) };
}

export const roomLibraries = (row) => {
  const list = row?.libraries ? parse(row.libraries, null) : null;
  return Array.isArray(list) && list.length ? list.filter((l) => LIB_ID.test(l)) : null;
};
