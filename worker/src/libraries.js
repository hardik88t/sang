// Libraries on the hosted Sang: a name over shared Google Drive folders (there
// are no PC folders here). Signed-in people make them; whoever made one (or
// the admin) changes or deletes it. Each room uses some of them, or all.
// What's in a Drive folder is kept in D1 and listed again when it's over half
// an hour old.
import { listDriveFolder, parseDriveFolder, driveThumb, DRIVE_PLAYABLE, DriveError } from '../../sources.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const STALE_MS = 30 * 60_000;
const LIB_ID = /^[a-z0-9-]{1,40}$/;
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

async function allLibraries(env) {
  const { results } = await env.DB.prepare('SELECT * FROM libraries ORDER BY created_at').all();
  return results.map((r) => ({ id: r.id, name: r.name, owner: r.owner_id, sources: parse(r.sources, []), hidden: parse(r.hidden, []) }));
}

// A Drive folder's list: from D1, or from Drive (and kept) when missing or `force`.
async function folder(env, id, { force = false } = {}) {
  const row = await env.DB.prepare('SELECT * FROM drive_folders WHERE id = ?').bind(id).first();
  if (row && !force) return { name: row.name, files: parse(row.files, []), at: row.listed_at };
  if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive folders need the site’s Drive API key (SANG_DRIVE_KEY).');
  let found;
  try {
    found = await listDriveFolder(id, env.SANG_DRIVE_KEY, `${env.SANG_PUBLIC_URL || 'https://localhost'}/`, { api: env.SANG_DRIVE_API || undefined, maxFiles: 2000 });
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
const known = async (env, id) => {
  const row = await env.DB.prepare('SELECT name, listed_at, files FROM drive_folders WHERE id = ?').bind(id).first();
  return row ? { name: row.name, at: row.listed_at, count: parse(row.files, []).length } : null;
};

async function view(env, user) {
  const libs = await allLibraries(env);
  return {
    canManage: Boolean(user),
    onPC: false,
    driveKey: Boolean(env.SANG_DRIVE_KEY),
    folders: [],
    libraries: await Promise.all(libs.map(async (l) => ({
      id: l.id,
      name: l.name,
      hidden: l.hidden,
      mine: Boolean(user && (user.id === l.owner || user.role === 'admin')),
      sources: await Promise.all(l.sources.map(async (s) => {
        const f = await known(env, s.drive);
        return { type: 'drive', id: s.drive, name: f?.name || 'Drive folder', count: f ? f.count : null, at: f?.at || null, url: `https://drive.google.com/drive/folders/${s.drive}` };
      })),
    }))),
  };
}

// Sources as a page sends them: { drive: "<link or id>" }, each listed first.
async function readSources(env, list) {
  if (!Array.isArray(list) || list.length > 20) throw new DriveError('A library holds up to 20 folders');
  const out = [];
  for (const s of list) {
    if (typeof s?.drive !== 'string') throw new DriveError('Here a library holds shared Google Drive folders');
    const id = parseDriveFolder(s.drive)?.id || (/^[\w-]{20,}$/.test(s.drive.trim()) ? s.drive.trim() : null);
    if (!id) throw new DriveError('That isn’t a Google Drive folder link (it looks like drive.google.com/drive/folders/…)');
    await folder(env, id);
    if (!out.some((x) => x.drive === id)) out.push({ drive: id });
  }
  return out;
}

//   GET  /api/libraries                (signed in)
//   POST /api/libraries                { name, sources }
//   POST /api/libraries/<id>           { name?, sources?, hide?, show? }   its maker or the admin
//   POST /api/libraries/<id>/refresh
//   POST /api/libraries/<id>/delete
export async function librariesApi(env, req, user, id, action) {
  if (!user) return json(401, { error: 'Sign in to manage libraries' });
  if (req.method === 'GET' && !id) return json(200, await view(env, user));
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Expected JSON' }); }
  const fail = (err) => json(400, { error: err instanceof DriveError ? err.message : 'That didn’t work' });

  if (!id) {
    const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the library a name' });
    const libs = await allLibraries(env);
    if (libs.length >= 100) return json(400, { error: 'That’s a lot of libraries: delete one first' });
    let sources;
    try { sources = await readSources(env, body.sources ?? []); } catch (err) { return fail(err); }
    const base = slug(name) || 'library';
    let lid = base, n = 2;
    while (libs.some((l) => l.id === lid)) lid = `${base}-${n++}`;
    await env.DB.prepare('INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(lid, name, user.id, JSON.stringify(sources), '[]', Date.now()).run();
    return json(201, await view(env, user));
  }

  if (!LIB_ID.test(id)) return json(404, { error: 'There’s no library by that name' });
  const lib = (await allLibraries(env)).find((l) => l.id === id);
  if (!lib) return json(404, { error: 'There’s no library by that name any more' });
  if (user.id !== lib.owner && user.role !== 'admin') return json(403, { error: 'Only whoever made the library can change it' });

  if (action === 'delete') {
    await env.DB.prepare('DELETE FROM libraries WHERE id = ?').bind(id).run();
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
    try { for (const s of lib.sources) await folder(env, s.drive, { force: true }); } catch (err) { return json(502, { error: err.message }); }
    return json(200, await view(env, user));
  }
  if (action) return json(404, { error: 'Not found' });

  let { name, sources, hidden } = lib;
  if (body.name !== undefined) {
    name = String(body.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the library a name' });
  }
  if (body.sources !== undefined) {
    try { sources = await readSources(env, body.sources); } catch (err) { return fail(err); }
  }
  const names = (v) => [].concat(v ?? []).filter((h) => typeof h === 'string' && h.length <= 600).slice(0, 500);
  if (body.hide !== undefined) hidden = [...new Set([...hidden, ...names(body.hide)])].slice(0, 2000);
  if (body.show !== undefined) hidden = hidden.filter((h) => !names(body.show).includes(h));
  await env.DB.prepare('UPDATE libraries SET name = ?, sources = ?, hidden = ? WHERE id = ?').bind(name, JSON.stringify(sources), JSON.stringify(hidden), id).run();
  return json(200, await view(env, user));
}

// The films in the libraries asked for (all when null), shaped as the PC's
// Sang shapes them: { path: "drive:<id>", name, drive, playable, duration,
// thumb, in: [{ lib, rel, hidden }] }. Stale lists are listed again after
// answering (waitUntil).
export async function libraryMovies(env, ctx, only) {
  const all = await allLibraries(env);
  const libs = all.filter((l) => !only || only.includes(l.id));
  const byKey = new Map();
  for (const l of libs) {
    for (const s of l.sources) {
      let f = null;
      try {
        const row = await env.DB.prepare('SELECT * FROM drive_folders WHERE id = ?').bind(s.drive).first();
        f = row ? { name: row.name, files: parse(row.files, []), at: row.listed_at } : await folder(env, s.drive);
      } catch { continue; }
      if (Date.now() - f.at > STALE_MS) ctx?.waitUntil?.(folder(env, s.drive, { force: true }).catch(() => {}));
      for (const x of f.files) {
        const key = `drive:${x.id}`;
        if (!byKey.has(key)) {
          const dot = x.name.lastIndexOf('.');
          byKey.set(key, { path: key, name: dot > 0 ? x.name.slice(0, dot) : x.name, drive: true, playable: DRIVE_PLAYABLE.test(x.name), duration: x.duration || 0, size: x.size, thumb: driveThumb(x.id), in: [] });
        }
        byKey.get(key).in.push({ lib: l.id, rel: (l.sources.length > 1 ? `${f.name}/` : '') + x.rel, hidden: l.hidden.includes(key) });
      }
    }
  }
  return { libraries: all.map((l) => ({ id: l.id, name: l.name, sources: l.sources.length })), movies: [...byKey.values()] };
}

export const roomLibraries = (row) => {
  const list = row?.libraries ? parse(row.libraries, null) : null;
  return Array.isArray(list) && list.length ? list.filter((l) => LIB_ID.test(l)) : null;
};
