// Zip links as playlists (the hosted Sang). Paste a link to a zip and it becomes
// a playlist of the videos inside: a source, like a Drive folder.
//
// Opening one reads only the zip's list of files, which sits at its end: Sang
// asks the link for that part (a Range request) and keeps the list in D1
// (`zips`). The link has to answer Range requests, as any file host does.
//
// Then the whole zip is copied into Sang's storage (a copy of kind `zip`, see
// ./copies.js and ./copier.js), up to SANG_ZIP_GB (20) in size. The copier then
// unpacks it (Copier.unpack): every video becomes a copy of its own, read out of
// the zip in storage, and the zip's copy is deleted once all are made. Until a
// video's copy is ready it plays out of the zip (in storage, or at its link).
//
// A video inside is a plain link to a made-up address (`zipEntryRef`), which
// Sang itself answers: /api/zip/<id>/<n>/<name> reads that file out of the zip
// as it plays, for signed-in people who may see the playlist. An entry that's
// stored as it is (video is nearly always stored) can be seeked; one that's
// squeezed (deflate) plays from the start only. A film a player can't play, like
// an MKV, gets a copy of its own the way any link does (./copies.js), and the
// copier reads it from here too (`openEntry`). Opening, listing or queueing a
// video copies nothing; adding the zip copies the zip.
import { DRIVE_PLAYABLE, parseZipEntry, zipEntryRef, ZIP_HOST } from '../../sources.js';
import { mediaVisibleFor } from './access.js';
import { askForCopy, CopyError, copiesOn, copyFor, rangeOf, removeCopy } from './copies.js';

export class ZipError extends Error {}

const TAIL = 65_558;                    // the end of a zip: its end record, and a comment up to 64 KB
const MAX_DIRECTORY = 8 * 1024 * 1024;
const MAX_FILES = 2000;
export const ZIP_VIDEO = /\.(mp4|m4v|webm|mov|mkv|avi|ogv|ts|mpg|mpeg|wmv|flv)$/i;
const MIME = { webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ts: 'video/mp2t' };
const NO_RANGE = 'That link doesn’t let Sang read part of the zip, which it needs to look inside';
export const STALE_MS = 30 * 60_000;
/** The most a zip may be, in bytes. */
export const zipLimit = (env) => (Number(env?.SANG_ZIP_GB) || 20) * 1e9;

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const plainHttp = (env) => { try { return new URL(env.SANG_PUBLIC_URL || 'https://x').protocol === 'http:'; } catch { return false; } };

/** The same for the same link: the first bytes of its hash. */
export async function zipId(url) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return [...new Uint8Array(sum)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A zip link's name for people: its file name without .zip. */
export function zipTitle(url) {
  try {
    let last = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    try { last = decodeURIComponent(last); } catch { /* keep as is */ }
    return (last.replace(/\.zip$/i, '').replace(/[._]+/g, ' ').trim() || new URL(url).host).slice(0, 120);
  } catch { return 'Zip file'; }
}

const web = (env, url) => {
  let u;
  try { u = new URL(url); } catch { throw new ZipError('That isn’t a link'); }
  if (!(u.protocol === 'https:' || (plainHttp(env) && u.protocol === 'http:'))) throw new ZipError('Only https links can open here');
  return u.href;
};

const ask = async (env, url, range, signal) => {
  let res;
  try {
    res = await fetch(web(env, url), { headers: { Range: range }, redirect: 'follow', signal: signal || AbortSignal.timeout(30_000) });
  } catch (err) {
    if (err instanceof ZipError) throw err;
    throw new ZipError('Couldn’t reach that link');
  }
  if (res.status === 206) return res;
  res.body?.cancel().catch(() => {});
  if (res.status === 200) throw new ZipError(NO_RANGE);
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410) throw new ZipError(`That link doesn’t open (${res.status}). It may have expired`);
  throw new ZipError(`That link answered ${res.status}`);
};

const whole = (res) => /\/(\d+)\s*$/.exec(res.headers.get('Content-Range') || '')?.[1];
const bytesOf = async (res) => new Uint8Array(await res.arrayBuffer());
const u64 = (view, at) => Number(view.getBigUint64(at, true));

/**
 * What's in a zip, from its end: { files: [{ n, name, size, csize, method, offset, nl }] }
 * for its videos, in the order the zip has them. Skips folders, hidden files
 * (like macOS's __MACOSX), locked ones and anything that isn't a video.
 */
export async function readZip(env, url) {
  const tailRes = await ask(env, url, `bytes=-${TAIL}`);
  const total = Number(whole(tailRes));
  const tail = await bytesOf(tailRes);
  if (!total || tail.length < 22) throw new ZipError('That isn’t a zip file');
  if (total > zipLimit(env)) throw new ZipError(`That zip is ${(total / 1e9).toFixed(1)} GB. Sang takes zips up to ${zipLimit(env) / 1e9} GB`);
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('That isn’t a zip file');
  let count = view.getUint16(eocd + 10, true);
  let size = view.getUint32(eocd + 12, true);
  let at = view.getUint32(eocd + 16, true);
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) {
    if (eocd < 20 || view.getUint32(eocd - 20, true) !== 0x07064b50) throw new ZipError('That zip file is damaged');
    const where = u64(view, eocd - 20 + 8);
    const big = await bytesOf(await ask(env, url, `bytes=${where}-${where + 55}`));
    const v = new DataView(big.buffer, big.byteOffset, big.byteLength);
    if (big.length < 56 || v.getUint32(0, true) !== 0x06064b50) throw new ZipError('That zip file is damaged');
    count = u64(v, 32); size = u64(v, 40); at = u64(v, 48);
  }
  if (size > MAX_DIRECTORY) throw new ZipError('That zip holds too many files');
  const first = total - tail.length;
  const dir = at >= first ? tail.subarray(at - first, at - first + size) : await bytesOf(await ask(env, url, `bytes=${at}-${at + size - 1}`));
  const d = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const text = new TextDecoder();
  const files = [];
  let p = 0;
  for (let n = 0; p + 46 <= dir.length && d.getUint32(p, true) === 0x02014b50; n++) {
    const flags = d.getUint16(p + 8, true);
    const method = d.getUint16(p + 10, true);
    let csize = d.getUint32(p + 20, true);
    let usize = d.getUint32(p + 24, true);
    const nl = d.getUint16(p + 28, true);
    const xl = d.getUint16(p + 30, true);
    const cl = d.getUint16(p + 32, true);
    let offset = d.getUint32(p + 42, true);
    const name = text.decode(dir.subarray(p + 46, p + 46 + nl));
    // Sizes and places too big for four bytes are in the extra field.
    for (let x = p + 46 + nl; x + 4 <= p + 46 + nl + xl;) {
      const id = d.getUint16(x, true);
      const len = d.getUint16(x + 2, true);
      if (id === 1) {
        let y = x + 4;
        if (usize === 0xffffffff) { usize = u64(d, y); y += 8; }
        if (csize === 0xffffffff) { csize = u64(d, y); y += 8; }
        if (offset === 0xffffffff) offset = u64(d, y);
      }
      x += 4 + len;
    }
    p += 46 + nl + xl + cl;
    const base = name.split('/').pop();
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || name.includes('/__MACOSX/') || base.startsWith('.') || !ZIP_VIDEO.test(base)) continue;
    if (flags & 1 || (method !== 0 && method !== 8)) continue;
    files.push({ n, name, size: usize, csize, method, offset, nl });
    if (files.length > MAX_FILES) throw new ZipError('That zip holds too many videos');
  }
  if (!files.length) throw new ZipError('There are no videos in that zip');
  return { files, size: total };
}

export const titleOf = (name) => name.split('/').pop().replace(/\.[a-z0-9]{2,4}$/i, '');

/** A zip's videos in watching order, as a page lists them: { n, name, title, size }. */
export const sorted = (files) => [...files].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

/**
 * A zip link's list: from D1, or from the link (and kept) when it's missing or
 * `force`. `strict`: only the link's own answer will do, never an earlier one.
 */
export async function zipOf(env, url, { force = false, strict = false } = {}) {
  const id = await zipId(url);
  const row = await env.DB.prepare('SELECT * FROM zips WHERE id = ?').bind(id).first();
  const kept = row && { id, url: row.url, name: row.name, files: parse(row.files, []), at: row.listed_at, size: row.size };
  if (kept && !force) return kept;
  let found;
  try {
    found = await readZip(env, url);
  } catch (err) {
    if (kept && !strict && !(err instanceof ZipError && err.message === 'There are no videos in that zip')) return kept;
    throw err instanceof ZipError ? err : new ZipError('Couldn’t reach that link');
  }
  const at = Date.now();
  const name = zipTitle(url);
  await env.DB.prepare('INSERT INTO zips (id, url, name, files, listed_at, size) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, files = excluded.files, listed_at = excluded.listed_at, size = excluded.size')
    .bind(id, url, name, JSON.stringify(found.files), at, found.size).run();
  return { id, url, name, files: found.files, at, size: found.size };
}

/** What a page is told about a zip it's already listed: its name and how many videos. */
export async function knownZip(env, url) {
  const row = await env.DB.prepare('SELECT name, listed_at, files FROM zips WHERE id = ?').bind(await zipId(url)).first();
  return row ? { name: row.name, at: row.listed_at, count: parse(row.files, []).length } : null;
}

/** The videos of a zip as library items, in order. */
export const videosOf = (zip) => sorted(zip.files).map((f) => ({
  kind: 'link', ref: refOf(zip, f), title: titleOf(f.name), info: { size: f.size, file: f.name },
}));

// ---------- The zip's own copy ----------

/** Copy a zip into storage for whoever adds it. It stays as long as a playlist follows it. */
export async function keepZip(env, user, zip) {
  if (!copiesOn(env)) return;
  // Every video is copied already (the zip was unpacked before): nothing to bring in.
  const all = await Promise.all(zip.files.map((f) => copyFor(env, 'link', refOf(zip, f)).then((r) => r?.state === 'ready', () => false)));
  if (all.every(Boolean)) return;
  try {
    const row = await askForCopy(env, user, { kind: 'zip', ref: zip.url, title: zip.name, why: 'asked', size: zip.size });
    if (row) await env.DB.prepare("UPDATE copies SET keep = 'forever', expires_at = NULL WHERE id = ?").bind(row.id).run();
  } catch (err) {
    throw err instanceof CopyError ? new ZipError(err.message) : err;
  }
}

/** A playlist of these zips is gone: their copies go too, unless someone else follows the zip. */
export async function releaseZips(env, urls) {
  if (!copiesOn(env)) return;
  for (const url of new Set(urls)) {
    if (await env.DB.prepare("SELECT 1 FROM media WHERE kind = 'zip' AND ref = ? LIMIT 1").bind(url).first()) continue;
    const row = await copyFor(env, 'zip', url).catch(() => null);
    if (row) await removeCopy(env, row);
    // Its videos' copies went with it, kept only for this zip.
    const { results } = await env.DB.prepare('SELECT DISTINCT c.* FROM copies c JOIN copy_links cl ON cl.copy_id = c.id WHERE cl.kind = ? AND instr(cl.ref, ?) = 1')
      .bind('link', `${ZIP_HOST}/${await zipId(url)}/`).all();
    for (const c of results) await removeCopy(env, c);
  }
}

// ---------- One video out of a zip ----------

/** The video a made-up address (zipEntryRef) stands for: { zip, file } or null. */
export async function entryOf(env, ref) {
  const at = parseZipEntry(ref);
  return at && env?.DB ? entryAt(env, at.id, at.n) : null;
}
async function entryAt(env, id, n) {
  const row = await env.DB.prepare('SELECT * FROM zips WHERE id = ?').bind(id).first();
  const file = row && parse(row.files, []).find((f) => f.n === n);
  return file ? { zip: { id: row.id, url: row.url, name: row.name }, file } : null;
}
/** Its made-up address. */
export const refOf = (zip, file) => zipEntryRef(zip.id, file.n, file.name.split('/').pop());

/** What a player is given for it. */
export const srcOf = (zip, file) => `/api/zip/${zip.id}/${file.n}/${encodeURIComponent(file.name.split('/').pop())}`;

/**
 * The link of a film in a zip, as a room or the solo page plays it: null when
 * `ref` isn't one. Only for someone who may see it (`userId`), so playing it
 * doesn't put it in a Library that could stream it.
 */
export async function entryLink(env, userId, ref) {
  const found = await entryOf(env, ref);
  if (!found) return null;
  const { zip, file } = found;
  if (!userId || !(await canSeeZipFilm(env, { id: userId }, ref))) throw new ZipError(GONE);
  return { kind: 'direct', title: titleOf(file.name).slice(0, 120), url: srcOf(zip, file), size: file.size, ...(DRIVE_PLAYABLE.test(file.name) ? {} : { prepare: true, version: `zip:${zip.id}:${file.n}`, type: 'video/x-matroska' }) };
}

// Where a video's bytes start inside the zip, learned from its header there.
// Kept for a while in this Worker, so a player's many requests ask once.
const starts = new Map();
// Bytes `from`..`to` of the zip: out of its copy in storage when that's ready, else from its link.
async function zipRange(env, zip, from, to, signal) {
  const copy = await copyFor(env, 'zip', zip.url).catch(() => null);
  if (copy?.state === 'ready' && copy.file) {
    const got = await env.FILMS.get(copy.file, { range: { offset: from, length: to - from + 1 } }).catch(() => null);
    if (got) return new Response(got.body);
  }
  return ask(env, zip.url, `bytes=${from}-${to}`, signal);
}

async function startOf(env, zip, file, signal) {
  const key = `${zip.id}/${file.n}`;
  if (starts.has(key)) return starts.get(key);
  const room = 30 + file.nl + 1024;
  let head = await bytesOf(await zipRange(env, zip, file.offset, file.offset + room - 1, signal));
  let v = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (head.length < 30 || v.getUint32(0, true) !== 0x04034b50) throw new ZipError('The zip changed since it was opened. Open it again');
  const at = file.offset + 30 + v.getUint16(26, true) + v.getUint16(28, true);
  if (starts.size > 500) starts.clear();
  starts.set(key, at);
  head = v = null;
  return at;
}

/**
 * The bytes of a video: `range` { offset, length } of it when it's stored as it
 * is, else all of it from the start (a squeezed one can't be seeked).
 * Returns { status, headers, body }.
 */
export async function entryStream(env, found, range = null, signal) {
  const { zip, file } = found;
  const start = await startOf(env, zip, file, signal);
  const type = MIME[file.name.split('.').pop().toLowerCase()] || 'video/mp4';
  if (file.method === 0) {
    const r = range || { offset: 0, length: file.size };
    const res = await zipRange(env, zip, start + r.offset, start + r.offset + r.length - 1, signal);
    return {
      status: range ? 206 : 200,
      headers: {
        'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(r.length),
        // Without a version a device can't keep it: it saves the film ahead only with one.
        ETag: `"zip-${zip.id}-${file.n}"`,
        ...(range ? { 'Content-Range': `bytes ${r.offset}-${r.offset + r.length - 1}/${file.size}` } : {}),
      },
      body: res.body,
    };
  }
  const res = await zipRange(env, zip, start, start + file.csize - 1, signal);
  return {
    status: 200,
    headers: { 'Content-Type': type, 'Accept-Ranges': 'none', 'Content-Length': String(file.size) },
    body: res.body.pipeThrough(new DecompressionStream('deflate-raw')),
  };
}

/** For the copier: the film from `offset` on, as a link would answer it. */
export async function openEntry(env, ref, offset, signal) {
  const found = await entryOf(env, ref);
  if (!found) throw new ZipError('That zip isn’t listed any more. Open it again');
  const size = found.file.size;
  const { status, headers, body } = await entryStream(env, found, found.file.method === 0 && offset ? { offset, length: size - offset } : null, signal);
  return new Response(body, { status, headers });
}

// ---------- Who may play it ----------

// Which of these videos may this account play? Those of a zip it can see
// somewhere (a playlist, an item, or a playlist shared in a room it has been
// in), and those someone who can see the zip put where this account sees them.
// A video's address alone proves nothing: anyone can write one down.
export const GONE = 'That video isn’t in a zip you can see any more, or it’s private';
export async function zipFilmsFor(env, user, refs) {
  const asked = [...new Set(refs)].flatMap((ref) => { const at = parseZipEntry(ref); return at ? [{ ref, zip: at.id }] : []; });
  if (!asked.length) return new Set();
  const { results } = await env.DB.prepare(`
    WITH asked AS MATERIALIZED (SELECT value ->> 'ref' AS ref, value ->> 'zip' AS zip FROM json_each(?2)),
      packs AS MATERIALIZED (SELECT m.id, m.owner_id, m.visibility, z.id AS zip FROM media m JOIN zips z ON z.url = m.ref
        WHERE m.kind = 'zip' AND z.id IN (SELECT zip FROM asked))
    SELECT a.ref FROM asked a JOIN packs m ON m.zip = a.zip WHERE ${mediaVisibleFor('m')}
    UNION
    SELECT a.ref FROM media i JOIN asked a ON a.ref = i.ref JOIN packs m ON m.zip = a.zip
    WHERE i.kind = 'link' AND ${mediaVisibleFor('i')} AND ${mediaVisibleFor('m', 'i.owner_id')}`)
    .bind(user.id, JSON.stringify(asked)).all();
  return new Set(results.map((r) => r.ref));
}
export const canSeeZipFilm = async (env, user, ref) => (await zipFilmsFor(env, user, [ref])).has(ref);

//   GET /api/zip/<id>/<n>/<name>      a video out of a zip, for those who may play it
export async function serveZip(env, req, user, [id, n]) {
  if (!user) return new Response('Sign in first', { status: 401 });
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Not allowed', { status: 405 });
  const found = /^[a-f0-9]{16}$/.test(id || '') && /^\d{1,5}$/.test(n || '') ? await entryAt(env, id, Number(n)) : null;
  if (!found || !(await canSeeZipFilm(env, user, refOf(found.zip, found.file)))) {
    return new Response(GONE, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const range = rangeOf(req.headers.get('Range'), found.file.size);
  if (range === false) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${found.file.size}` } });
  try {
    const out = await entryStream(env, found, found.file.method === 0 ? range : null, req.signal);
    const headers = new Headers({ ...out.headers, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') { out.body?.cancel().catch(() => {}); return new Response(null, { status: out.status, headers }); }
    return new Response(out.body, { status: out.status, headers });
  } catch (err) {
    if (!(err instanceof ZipError)) console.error(err);
    return json(502, { error: err instanceof ZipError ? err.message : 'That didn’t work' });
  }
}
