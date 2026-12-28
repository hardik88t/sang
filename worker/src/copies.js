// Copies of films in Sang's own storage, a private R2 bucket (binding FILMS).
//
// A film plays straight from its link, for as many people as the link takes.
// Sang copies it only when it has to, and only once someone presses play:
//   a link       when someone's player gives up on it
//   a Drive film never by itself: it plays from Google, and a device that can't
//                read it as it is converts it on that device
//   a stream     (.m3u8) never by itself either, only when someone asks
// Anyone can also press Save in Sang. Opening, queueing or listing a film never
// copies it. Each copy is made by a Copier (./copier.js), which turns an MKV
// into an MP4 with every audio track kept.
//
// Some links open only once or twice. So Sang opens a link before anyone's
// player does and holds that connection (holdLink): a copy starts from it, and
// if the film plays for everyone, Sang lets go and has read next to nothing.
//
// How long they stay: a week for people the admin trusts, a day for everyone
// else. The admin can keep one a week, 30 days or for good. The bucket has a
// limit (SANG_COPIES_GB, 100 unless set):
//   past its time   goes at once
//   from half full  the oldest copies of people not trusted go
//   from 80%        the oldest trusted ones go too, and the admin page says so
//   full            no new copies
// One kept for 30 days or for good is never cleared to make room, and neither is
// one that was playing in the last half hour.
//
// The same film added twice is one copy: `copy_links` says which links it
// stands in for. Copies are served from here (/copies/<id>/<key>/<file>) to
// signed-in people who have its key, which comes only with a film they may play.
import { parseMediaLink, parseZipEntry, linkOfKey, lookUpDrive, DriveError } from '../../sources.js';
import { listedFor } from './access.js';
import { keepWatched } from './libraries.js';
import { canSeeZipFilm, entryOf, GONE as ZIP_GONE, ZipError } from './zips.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const GB = 1e9;
export const IN_USE_MS = 30 * 60_000;
const STALLED_MS = HOUR;
export const KEEPS = { week: 7 * DAY, month: 30 * DAY, forever: null };
const PINNED = "('month', 'forever')";
const MAKING = "('copying', 'converting')";
// What the admin can have a finished copy made to fit in, in GB, or how high its picture may be, and how many at once.
const FITS = [2, 3];
const HEIGHTS = [1080, 720, 480];
const SMALLER = 0.8;                    // with a height, it may take this much of what it took at the very most
const SHRINK_AT_ONCE = 3;
export const COPY_ID = /^[a-f0-9]{16}$/;

export class CopyError extends Error {}
export const copiesOn = (env) => Boolean(env.FILMS && env.COPIER);
export const limits = (env) => {
  const all = (Number(env.SANG_COPIES_GB) || 100) * GB;
  return { all, trim: all * 0.5, warn: all * 0.8 };
};
export const folderOf = (id) => `films/${id}/`;
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const copier = (env, id) => (path, body = {}) => env.COPIER.get(env.COPIER.idFromName(id))
  .fetch(new Request(`https://copier${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) }))
  .then((r) => r.json());

const TRUSTED = "(u.role = 'admin' OR u.trusted = 1)";
const ALIVE = '(c.expires_at IS NULL OR c.shrinking IS NOT NULL OR c.expires_at > ?1 OR c.used_at > ?2)';
const read = async (env, where, ...args) => {
  const now = Date.now();
  return (await env.DB.prepare(`SELECT c.*, u.username AS by_name, COALESCE(${TRUSTED}, 0) AS trusted FROM copies c LEFT JOIN users u ON u.id = c.owner_id WHERE ${ALIVE} AND ${where}`)
    .bind(now, now - IN_USE_MS, ...args).all()).results;
};
export const copyById = async (env, id) => (await read(env, 'c.id = ?3', id))[0] || null;
/** The copy that stands in for a link, whatever state it's in. */
export const copyFor = async (env, kind, ref) => (copiesOn(env)
  ? (await read(env, 'c.id = (SELECT copy_id FROM copy_links WHERE kind = ?3 AND ref = ?4)', kind, ref))[0] || null
  : null);

// ---------- A link held open ----------

/** Open a link and hold it for a few minutes: what it answered, and the `id` a copy made from it would have. */
export async function holdLink(env, ref) {
  const id = hex(8);
  const facts = await copier(env, id)('/hold', { ref });
  if (facts.error) throw new Error(facts.error);
  return { ...facts, id: facts.held ? id : null };
}
const stillHeld = async (env, id, ref) => (COPY_ID.test(id || '') ? (await copier(env, id)('/held', { ref })).facts : null);
export const letGo = (env, id) => copier(env, id)('/let-go').catch(() => {});

// ---------- What a page is told ----------

// ?part: a player keeps a whole film on its device (sw.js), but not half of one.
const srcOf = (row) => `/copies/${row.id}/${row.key}/${row.file.split('/').pop()}${row.state === 'ready' ? '' : '?part=1'}`;
// Its files never change, so a file's name says which version it is.
const etagOf = (file) => `"${file.replace(/^films\//, '').replace(/[^\w.-]/g, '-')}"`;
export const playable = (row) => Boolean(row?.kind !== 'zip' && row?.file && (row.state === 'ready' || row.state === 'part' || row.state === 'copying' || row.state === 'converting'));
// `until`: a copy that stopped partway plays up to there.
export const copyView = (row) => ({
  id: row.id, key: row.key, state: row.state, pct: row.pct, why: row.why,
  ...(row.file && row.state !== 'ready' ? { until: row.duration } : {}),
  ...(row.error ? { error: row.error } : {}),
  // A zip's copy is read by Sang, never handed out whole.
  ...(row.state === 'ready' ? { ...(row.kind === 'zip' ? {} : { src: srcOf(row) }), size: row.file_size, expires: row.expires_at } : {}),
});
/** A film's media with its copy in: played from the copy as soon as there's something to play. */
export function withCopy(media, row) {
  if (!media || !row) return media;
  const copy = copyView(row);
  if (!playable(row)) return { ...media, copy };
  const { kind: _, prepare: __, ...rest } = media;
  return {
    ...rest,
    kind: 'direct',
    src: srcOf(row),
    size: row.file_size,
    version: etagOf(row.file),
    type: row.type || 'video/mp4',
    prepare: row.type === 'video/x-matroska',
    copy,
  };
}

// ---------- Making one ----------

/**
 * Get a film copied, or say how its copy is doing. `why`: people, unplayable or
 * asked. `room`: told how it goes. `hold`: its link, held open (holdLink).
 */
export async function askForCopy(env, user, { kind, ref, title, why, room = null, size = 0, hold = null }) {
  if (!copiesOn(env)) throw new CopyError('This Sang has no storage for copies');
  if (kind !== 'drive_file' && kind !== 'link' && kind !== 'zip') throw new CopyError(kind === 'youtube' ? 'YouTube doesn’t let its videos be saved' : 'Only a single video can be copied');
  const had = await copyFor(env, kind, ref);
  if (had) {
    if (hold) letGo(env, hold);
    if (room) await copier(env, had.id)('/room', { room: { room, kind, ref } });
    if (why === 'join') return had;
    const again = had.state === 'failed' || had.state === 'part' || (why === 'unplayable' && had.state === 'ready');
    if (again) await copier(env, had.id)('/again', { kind, ref, why });
    return again ? copyById(env, had.id) : had;
  }
  if (why === 'join') return null;
  if (!(await makeSpace(env, size))) throw new CopyError('Sang’s storage is full. The admin can clear some space');
  const id = kind === 'link' && await stillHeld(env, hold, ref) ? hold : hex(8);
  const now = Date.now();
  const linked = await env.DB.prepare(`INSERT INTO copies (id, key, owner_id, title, kind, ref, state, why, size, space, created_at, updated_at, used_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'copying', ?7, ?8, ?8, ?9, ?9, ?9 WHERE NOT EXISTS (SELECT 1 FROM copy_links WHERE kind = ?5 AND ref = ?6)`)
    .bind(id, hex(12), user.id, String(title || 'Video').slice(0, 140), kind, ref, why, size, now).run()
    .then(() => env.DB.prepare('INSERT INTO copy_links (kind, ref, copy_id) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM copies WHERE id = ?3) ON CONFLICT(kind, ref) DO NOTHING').bind(kind, ref, id).run())
    .then(() => copyFor(env, kind, ref));
  if (linked?.id !== id) {                    // someone else asked at the same moment, or a dead copy still holds the link
    await env.DB.prepare('DELETE FROM copies WHERE id = ?').bind(id).run();
    if (linked) return askForCopy(env, user, { kind, ref, title, why, room, size });
    const dead = await env.DB.prepare('SELECT c.* FROM copies c JOIN copy_links cl ON cl.copy_id = c.id WHERE cl.kind = ? AND cl.ref = ?').bind(kind, ref).first();
    if (!dead) throw new CopyError('That didn’t work. Try again');
    await removeCopy(env, dead);
    return askForCopy(env, user, { kind, ref, title, why, room, size });
  }
  await copier(env, id)('/start', { kind, ref, why, room });
  return copyById(env, id);
}

/** A copy that stopped partway goes on from a new link to the same file. */
export async function carryOn(env, row, { kind, ref }) {
  await env.DB.prepare('INSERT INTO copy_links (kind, ref, copy_id) VALUES (?1, ?2, ?3) ON CONFLICT(kind, ref) DO UPDATE SET copy_id = ?3').bind(kind, ref, row.id).run();
  await copier(env, row.id)('/again', { kind, ref, why: 'asked' });
  return copyById(env, row.id);
}

// ---------- Space ----------

const total = async (env, where = '1', ...args) => Number((await env.DB.prepare(`SELECT COALESCE(SUM(c.space), 0) AS n FROM copies c LEFT JOIN users u ON u.id = c.owner_id WHERE ${where}`).bind(...args).first())?.n || 0);

/** Clears what may go so `need` more bytes fit. False when they can't. `except`: the copy they're for. */
export async function makeSpace(env, need = 0, except = '') {
  const now = Date.now();
  const { all, trim, warn } = limits(env);
  const idle = `c.state NOT IN ${MAKING} AND c.shrinking IS NULL AND c.used_at <= ?1`;
  const { results: late } = await env.DB.prepare(`SELECT c.* FROM copies c WHERE ${idle} AND c.expires_at <= ?2`).bind(now - IN_USE_MS, now).all();
  for (const row of late) await removeCopy(env, row);
  // Don't clear anything for a film that couldn't fit anyway.
  const stays = await total(env, `c.id <> ?2 AND NOT (${idle} AND c.keep NOT IN ${PINNED})`, now - IN_USE_MS, except);
  if (stays + need > all) return false;
  let used = await total(env, 'c.id <> ?1', except);
  for (const [upTo, whose] of [[trim, `c.keep = 'auto' AND NOT COALESCE(${TRUSTED}, 0)`], [warn, `c.keep NOT IN ${PINNED}`]]) {
    if (used + need <= upTo) continue;
    const { results } = await env.DB.prepare(`SELECT c.* FROM copies c LEFT JOIN users u ON u.id = c.owner_id WHERE ${idle} AND c.id <> ?2 AND c.space > 0 AND ${whose} ORDER BY c.created_at`).bind(now - IN_USE_MS, except).all();
    for (const row of results) {
      if (used + need <= upTo) break;
      await removeCopy(env, row);
      used -= row.space;
    }
  }
  return used + need <= all;
}

/** The copy and all its files. Its rooms play from the link again, or (`end`) stop. */
export async function removeCopy(env, row, { end = false } = {}) {
  await copier(env, row.id)('/stop', { end }).catch((err) => console.error(err));
  await deleteFiles(env, await filesIn(env, folderOf(row.id)));
  await env.DB.prepare('DELETE FROM copy_links WHERE copy_id = ?').bind(row.id).run();
  await env.DB.prepare('DELETE FROM copies WHERE id = ?').bind(row.id).run();
}

async function filesIn(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.FILMS.list({ prefix, ...(cursor ? { cursor } : {}) });
    out.push(...page.objects.map((o) => ({ key: o.key, size: o.size, at: Number(o.uploaded) || 0 })));
    cursor = page.truncated ? page.cursor : null;
  } while (cursor);
  return out;
}
async function deleteFiles(env, files) {
  for (let i = 0; i < files.length; i += 1000) await env.FILMS.delete(files.slice(i, i + 1000).map((f) => f.key));
}

// ---------- Cleaning up ----------

// Is the film still in anyone's Library, by itself or in a Drive folder they follow?
const WANTED = `EXISTS (SELECT 1 FROM copy_links cl WHERE cl.copy_id = c.id AND (
  EXISTS (SELECT 1 FROM media m WHERE m.kind = cl.kind AND m.ref = cl.ref)
  OR (cl.kind = 'drive_file' AND EXISTS (SELECT 1 FROM drive_folders d JOIN media m ON m.kind = 'drive_folder' AND m.ref = d.id WHERE instr(d.files, '"' || cl.ref || '"') > 0))
  OR (cl.kind = 'link' AND EXISTS (SELECT 1 FROM zips z JOIN media m ON m.kind = 'zip' AND m.ref = z.url WHERE instr(cl.ref, 'https://zip.sang.invalid/' || z.id || '/') = 1))))`;
// May the account with id ?1 know which film it is? Theirs, or listed for them.
const KNOWN = `(c.owner_id = ?1 OR EXISTS (SELECT 1 FROM copy_links cl JOIN media m ON m.kind = cl.kind AND m.ref = cl.ref WHERE cl.copy_id = c.id AND (${listedFor('m', 'media')}
  OR EXISTS (SELECT 1 FROM library_items li JOIN libraries l ON l.id = li.library_id WHERE li.media_id = m.id AND ${listedFor('l', 'library')}))))`;

/**
 * What nobody needs: [{ what, bytes, title, go }]. what: expired, half (an
 * upload that stopped), duplicate, leftover (an MKV whose MP4 is made, say) or
 * orphan (its film is in nobody's Library, or nothing knows the file).
 */
async function clutter(env, user = null) {
  const now = Date.now();
  const { results: rows } = await env.DB.prepare(`SELECT c.*, ${WANTED} AS wanted, ${user ? KNOWN : '1'} AS known FROM copies c WHERE ?1 = ?1 ORDER BY c.created_at`).bind(user?.id ?? 0).all();
  const files = await filesIn(env, 'films/');
  const out = [];
  const first = new Map();
  for (const row of rows) {
    const making = row.state === 'copying' || row.state === 'converting';
    const busy = row.used_at > now - IN_USE_MS || row.shrinking !== null;
    const pinned = row.keep === 'month' || row.keep === 'forever';
    const twin = row.state === 'ready' && row.print ? first.get(row.print) : null;
    const what = making ? (row.updated_at < now - STALLED_MS ? 'half' : null)
      : row.state === 'failed' ? 'half'
        : busy ? null
          : row.expires_at !== null && row.expires_at <= now ? 'expired'
            : twin && !pinned ? 'duplicate'
              : !row.wanted && !pinned && row.created_at < now - HOUR ? 'orphan' : null;
    if (row.state === 'ready' && row.print && !twin && !what) first.set(row.print, row);
    if (what) {
      out.push({ what, bytes: row.space, title: row.title, go: async () => {
        if (what === 'duplicate') await env.DB.prepare('UPDATE copy_links SET copy_id = ? WHERE copy_id = ?').bind(twin.id, row.id).run();
        await removeCopy(env, row);
      } });
      continue;
    }
    // Beside the film itself: only what a copy that stopped partway needs to carry on.
    // (Someone may still be watching the file a smaller one took the place of.)
    if (row.state !== 'ready' || busy) continue;
    for (const f of files.filter((x) => x.key.startsWith(folderOf(row.id)) && x.key !== row.file && x.at < now - 5 * 60_000)) {
      out.push({ what: 'leftover', bytes: f.size, title: row.title, go: () => deleteFiles(env, [f]) });
    }
  }
  const known = new Set(rows.map((r) => r.id));
  for (const f of files) {
    if (!known.has(f.key.split('/')[1])) out.push({ what: 'orphan', bytes: f.size, title: null, go: () => deleteFiles(env, [f]) });
  }
  return out;
}

/** From the Worker's timer: every hour, and with `all` (once a night) the sweep too. */
export async function tidyCopies(env, { all = false } = {}) {
  if (!copiesOn(env)) return;
  await makeSpace(env);
  if (all) for (const x of await clutter(env)) await x.go().catch((err) => console.error(err));
}

// ---------- Playing one ----------

const bad = (status, text) => new Response(text, { status, headers: { 'Cache-Control': 'no-store' } });
const EXT = { 'video/webm': 'webm', 'video/x-matroska': 'mkv' };
const fileName = (t) => String(t || 'Film').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Film';

//   GET /copies/<id>/<key>/<file>        (?save=1: as a file to keep)
export async function serveCopy(env, ctx, req, user, [id, key, name], url) {
  if (!user) return bad(401, 'Sign in first');
  if (req.method !== 'GET' && req.method !== 'HEAD') return bad(405, 'Not allowed');
  const row = copiesOn(env) && COPY_ID.test(id || '') && /^[\w-]+\.[a-z0-9]{2,4}$/.test(name || '') ? await copyById(env, id) : null;
  if (!row || row.key !== key || !row.file) return bad(404, 'That copy isn’t there any more');
  const object = `${folderOf(id)}${name}`;
  const head = await env.FILMS.head(object);
  if (!head) return bad(404, 'That copy isn’t there any more');
  const headers = new Headers({
    'Content-Type': row.type || 'video/mp4', 'Accept-Ranges': 'bytes', ETag: etagOf(object), 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff',
  });
  if (url.searchParams.get('save')) {
    const called = `${fileName(row.title)}.${EXT[row.type] || 'mp4'}`;
    headers.set('Content-Disposition', `attachment; filename="${called.replace(/[^\x20-\x7e]|["%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(called)}`);
  }
  const range = rangeOf(req.headers.get('Range'), head.size);
  if (range === false) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } });
  if (Date.now() - row.used_at > 5 * 60_000) {
    ctx?.waitUntil?.(env.DB.prepare('UPDATE copies SET used_at = ? WHERE id = ?').bind(Date.now(), id).run().catch(() => {}));
  }
  headers.set('Content-Length', String(range ? range.length : head.size));
  if (range) headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
  if (req.method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers });
  const got = await env.FILMS.get(object, range ? { range } : undefined);
  if (!got) return bad(404, 'That copy isn’t there any more');
  return new Response(got.body, { status: range ? 206 : 200, headers });
}

// One range of a file: null for all of it, false when it's outside.
export function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  return from >= size || to < from ? false : { offset: from, length: to - from + 1 };
}

// ---------- For the converter ----------

// What the container that makes an MP4 may do, with a word good for that one job:
//   GET /api/copy-work/<id>/<word>/in        read the copied file (Range)
//   PUT /api/copy-work/<id>/<word>/out/<n>   hand in part n of the MP4  ->  { partNumber, etag }
// A file that stopped partway reads as whole, with nothing between what came
// (`have`) and its end (`tail`, kept apart, where an MP4 lists what's in it).
export async function copyWork(env, req, [id, word, what, n]) {
  const row = copiesOn(env) && COPY_ID.test(id || '') && word ? await env.DB.prepare('SELECT job FROM copies WHERE id = ?').bind(id).first() : null;
  const job = row?.job ? JSON.parse(row.job) : null;
  if (!job?.word || job.word.length !== word.length || job.word !== word) return bad(404, 'Not found');
  if (what === 'in' && job.in && req.method === 'GET') {
    const size = job.tail ? job.size : job.have;
    const range = rangeOf(req.headers.get('Range'), size) ?? { offset: 0, length: size };
    if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const tailAt = job.tail ? job.tail.at : size;
    if (range.offset >= job.have && range.offset < tailAt) return bad(410, 'This part never came');
    const inTail = range.offset >= tailAt;
    const start = inTail ? range.offset - tailAt : range.offset;
    const length = Math.min(range.length, inTail ? size - range.offset : job.have - range.offset);
    const got = await env.FILMS.get(inTail ? job.tail.key : job.in, { range: { offset: start, length } });
    if (!got) return bad(404, 'Not found');
    return new Response(got.body, {
      status: 206,
      headers: { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': String(length), 'Content-Range': `bytes ${range.offset}-${range.offset + length - 1}/${size}`, 'Cache-Control': 'no-store' },
    });
  }
  const part = Number(n);
  if (what === 'out' && req.method === 'PUT' && Number.isInteger(part) && part >= 1 && part <= 10_000) {
    try {
      const { partNumber, etag } = await env.FILMS.resumeMultipartUpload(job.out, job.upload).uploadPart(part, req.body);
      return json(200, { partNumber, etag });
    } catch (err) {
      console.error(err);
      return bad(502, 'That part didn’t go in');
    }
  }
  return bad(404, 'Not found');
}

// ---------- The pages' API ----------

//   POST /api/copies               { link } or { movie }, title?, why?, hold?   save a copy (it goes in your Library too)
//   GET  /api/copies/<id>/<key>    how it's going
// `check(link)` looks a plain link up (room.js checkLink).
export async function copiesApi(env, req, user, [id, key], check) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (!copiesOn(env)) return json(404, { error: 'This Sang has no storage for copies' });
  if (id) {
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    const row = COPY_ID.test(id) ? await copyById(env, id) : null;
    if (!row || row.key !== key) return json(404, { error: 'That copy isn’t there any more' });
    return json(200, { copy: copyView(row), media: playable(row) ? withCopy({ title: row.title }, row) : null });
  }
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const body = await req.json().catch(() => null);
  const found = parseMediaLink(typeof body?.link === 'string' ? body.link : linkOfKey(typeof body?.movie === 'string' ? body.movie : '') || '');
  if (!found) return json(400, { error: 'Paste a Google Drive or video link' });
  if (found.kind === 'zip') return json(400, { error: 'A zip is copied when you add it as a playlist' });
  let title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const why = body.why === 'unplayable' ? 'unplayable' : 'asked';
  const hold = typeof body.hold === 'string' ? body.hold : null;
  try {
    // A film in a zip is copied for those who may see it, and no one else is told its copy's key.
    const inZip = found.kind === 'link' ? await entryOf(env, found.ref) : null;
    if (inZip && !(await canSeeZipFilm(env, user, inZip.zip.id, found.ref))) throw new CopyError(ZIP_GONE);
    let row = await copyFor(env, found.kind, found.ref);
    let info = {};
    if (!row || row.state === 'failed' || row.state === 'part') {
      let size = 0;
      if (found.kind === 'drive_file') {
        if (!env.SANG_DRIVE_KEY) throw new DriveError('Drive links aren’t set up on this Sang (it needs a Drive API key).');
        const f = await lookUpDrive(found.ref, env.SANG_DRIVE_KEY, `${env.SANG_PUBLIC_URL || 'https://localhost'}/`, env.SANG_DRIVE_API || undefined);
        size = f.size;
        info = { size: f.size, version: f.version };
        title ||= f.name.replace(/\.[a-z0-9]{2,4}$/i, '');
      } else if (found.kind === 'link') {
        if (inZip) {
          size = inZip.file.size;
          title ||= inZip.file.name.split('/').pop().replace(/\.[a-z0-9]{2,4}$/i, '').slice(0, 120);
        } else {
          const held = await stillHeld(env, hold, found.ref);
          const l = await check(found.ref, held && (async () => held));
          if (l.kind === 'hls' && why !== 'asked') throw new CopyError('A stream is saved only when someone asks');
          size = l.size || 0;
          title ||= l.title;
        }
      }
      row = await askForCopy(env, user, { ...found, title, why, size, hold });
    } else if (why === 'unplayable') row = await askForCopy(env, user, { ...found, title: row.title, why });
    await keepWatched(env, user.id, { ...found, title: title || row.title, info }).catch((err) => console.error(err));
    return json(200, { copy: copyView(row) });
  } catch (err) {
    const known = err instanceof CopyError || err instanceof DriveError || err instanceof ZipError;
    if (!known) console.error(err);
    return json(known ? 400 : 502, { error: known ? err.message : 'That didn’t work' });
  }
}

/** Which of these items have a copy, for the Library: `kind:ref` -> what a page is told. */
export async function copiesOf(env) {
  if (!copiesOn(env)) return new Map();
  const now = Date.now();
  const { results } = await env.DB.prepare(`SELECT cl.kind AS of_kind, cl.ref AS of_ref, c.* FROM copy_links cl JOIN copies c ON c.id = cl.copy_id WHERE ${ALIVE}`).bind(now, now - IN_USE_MS).all();
  return new Map(results.map((r) => [`${r.of_kind}:${r.of_ref}`, copyView(r)]));
}

// ---------- The admin's storage page ----------

//   GET  /api/admin/storage                    { used, limit, warn, copies }
//   GET  /api/admin/storage/tidy               what "clean up now" would clear
//   POST /api/admin/storage/tidy               clear it
//   POST /api/admin/storage/<id>/keep          { for: week, month or forever }
//   POST /api/admin/storage/<id>/shrink        { height: 1080, 720 or 480 }, as small as it goes (AV1), or with
//                                              everywhere: true for old devices too (H.264); or { to: 2 or 3 } GB.
//                                              In place of the big file, or beside it with keep: true; { to: 0 } to stop
//   POST /api/admin/storage/<id>/mine          out of everyone else's Library and playlists
//   POST /api/admin/storage/<id>/delete        the copy, and its film out of everyone's
// The admin sees every copy's name, and which zip a film came from. A film
// that is someone's private one (`private`) has no address and can't be taken.
export async function storageApi(env, req, user, target, sub) {
  if (!copiesOn(env)) return json(404, { error: 'This Sang has no storage for copies' });
  const get = req.method === 'GET';
  if (!target && get) return json(200, await storageView(env, user));
  if (target === 'tidy' && !sub) {
    const list = await clutter(env, user);
    const bytes = list.reduce((n, x) => n + x.bytes, 0);
    if (get) return json(200, { bytes, items: list.map(({ what, bytes: b, title }) => ({ what, bytes: b, title })) });
    for (const x of list) await x.go();
    return json(200, { cleared: list.length, bytes, ...await storageView(env, user) });
  }
  if (get) return json(404, { error: 'Not found' });
  const row = COPY_ID.test(target || '') ? await env.DB.prepare(`SELECT c.*, ${KNOWN} AS known FROM copies c WHERE c.id = ?2`).bind(user.id, target).first() : null;
  if (!row) return json(404, { error: 'That copy isn’t there any more' });
  if (sub === 'keep') {
    const how = (await req.json().catch(() => null))?.for;
    if (!Object.hasOwn(KEEPS, how)) return json(400, { error: 'Keep it a week, 30 days or forever' });
    await env.DB.prepare('UPDATE copies SET keep = ?, expires_at = ? WHERE id = ?').bind(how, KEEPS[how] === null ? null : Date.now() + KEEPS[how], row.id).run();
    return json(200, await storageView(env, user));
  }
  if (sub === 'shrink') {
    const { to, height, everywhere = false, keep = false } = await req.json().catch(() => null) || {};
    if (to === 0) {
      await copier(env, row.id)('/shrink-stop');
      return json(200, await storageView(env, user));
    }
    if (height === undefined ? !FITS.includes(to) : !HEIGHTS.includes(height)) return json(400, { error: 'Pick 1080p, 720p or 480p, or fit it in 2 GB or 3 GB' });
    if (row.state !== 'ready' || !row.file || row.kind === 'zip') return json(400, { error: 'Only a finished film can be made smaller' });
    if (row.shrinking !== null) return json(400, { error: 'It’s being made smaller already' });
    if (height === undefined && row.file_size <= to * GB) return json(400, { error: `It’s under ${to} GB already` });
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM copies WHERE shrinking IS NOT NULL OR (from_id IS NOT NULL AND state = 'converting')").first();
    if (n >= SHRINK_AT_ONCE) return json(400, { error: `${SHRINK_AT_ONCE} films are being made smaller already. Wait for one to finish` });
    const from = { key: row.file, size: row.file_size };
    const how = height === undefined ? { most: to * GB } : { most: Math.floor(row.file_size * SMALLER), picture: { height, everywhere: everywhere === true } };
    if (keep) {
      if (!row.known) return json(400, { error: 'It’s someone’s private film, so it can’t be copied for you' });
      if (await env.DB.prepare("SELECT 1 FROM copies WHERE from_id = ? AND state = 'converting'").bind(row.id).first()) return json(400, { error: 'A smaller copy of it is being made already' });
      const made = await smallerCopy(env, user, row, from, how, height === undefined ? `under ${to} GB` : `${height}p`);
      return made.error ? json(400, made) : json(200, await storageView(env, user));
    }
    // The new file isn't counted while it's made: this has to work when the storage is full.
    await env.DB.prepare('UPDATE copies SET shrinking = 0, note = NULL WHERE id = ?').bind(row.id).run();
    const started = await copier(env, row.id)('/shrink', { from, ...how }).catch((err) => { console.error(err); return { error: 'That didn’t work' }; });
    if (started.error) {
      await env.DB.prepare('UPDATE copies SET shrinking = NULL WHERE id = ?').bind(row.id).run();
      return json(400, { error: started.error });
    }
    return json(200, await storageView(env, user));
  }
  if (sub === 'mine') {
    if (!row.known) return json(400, { error: 'It’s someone’s private film, so it can’t go in your Library. You can delete it' });
    await outOfLibraries(env, row.id, user.id);
    const { results } = await env.DB.prepare('SELECT kind, ref FROM copy_links WHERE copy_id = ?').bind(row.id).all();
    const has = await env.DB.prepare('SELECT 1 FROM media m JOIN copy_links cl ON cl.kind = m.kind AND cl.ref = m.ref WHERE cl.copy_id = ? AND m.owner_id = ? LIMIT 1').bind(row.id, user.id).first();
    if (!has && results.length) await keepWatched(env, user.id, { ...results[0], title: row.title });
    await env.DB.prepare('UPDATE copies SET owner_id = ? WHERE id = ?').bind(user.id, row.id).run();
    return json(200, await storageView(env, user));
  }
  if (sub === 'delete') {
    await outOfLibraries(env, row.id, null);
    await removeCopy(env, row, { end: true });
    return json(200, await storageView(env, user));
  }
  return json(404, { error: 'Not found' });
}

// A second, smaller copy of a film, for the admin who asked. It comes from no
// link, so it gets a made-up address of its own, and goes in their Library once
// it's made. It stays as long as the first one does.
async function smallerCopy(env, user, row, from, how, called) {
  if (!(await makeSpace(env, how.most))) return { error: 'Sang’s storage is full. Clear some space, or put the smaller one in its place' };
  const id = hex(8);
  const now = Date.now();
  const ref = `https://copy.sang.invalid/${hex(8)}/film.mp4`;
  await env.DB.prepare(`INSERT INTO copies (id, key, owner_id, title, kind, ref, state, why, size, space, keep, expires_at, from_id, created_at, updated_at, used_at)
    VALUES (?1, ?2, ?3, ?4, 'link', ?5, 'converting', 'asked', ?6, ?6, ?7, ?8, ?9, ?10, ?10, ?10)`)
    .bind(id, hex(12), user.id, `${row.title.slice(0, 120)} (${called})`, ref, how.most, row.keep, row.keep === 'auto' ? null : row.expires_at, row.id, now).run();
  await env.DB.prepare("INSERT INTO copy_links (kind, ref, copy_id) VALUES ('link', ?, ?)").bind(ref, id).run();
  const started = await copier(env, id)('/smaller', { kind: 'link', ref, from, source: row.id, ...how }).catch((err) => { console.error(err); return { error: 'That didn’t work' }; });
  if (started.error) {
    await env.DB.prepare('DELETE FROM copy_links WHERE copy_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM copies WHERE id = ?').bind(id).run();
  }
  return started;
}

async function storageView(env, user) {
  const now = Date.now();
  const { results } = await env.DB.prepare(`SELECT c.*, u.username AS by_name, COALESCE(${TRUSTED}, 0) AS trusted, ${KNOWN} AS known,
      (SELECT COUNT(DISTINCT m.owner_id) FROM media m JOIN copy_links cl ON cl.kind = m.kind AND cl.ref = m.ref WHERE cl.copy_id = c.id) AS people
    FROM copies c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.created_at DESC`).bind(user.id).all();
  const { all, warn } = limits(env);
  const { results: zips } = await env.DB.prepare('SELECT id, name FROM zips').all();
  const zipName = new Map(zips.map((z) => [z.id, z.name]));
  return {
    used: results.reduce((n, r) => n + r.space, 0),
    limit: all,
    warn,
    copies: results.map((r) => ({
      id: r.id, title: r.title, private: !r.known, kind: r.kind, zip: (r.kind === 'link' && zipName.get(parseZipEntry(r.ref)?.id)) || null,
      size: r.state === 'ready' ? r.file_size || r.size : r.size, by: r.by_name || null, trusted: Boolean(r.trusted), state: r.state, pct: r.pct,
      bytes: r.space, created: r.created_at, expires: r.expires_at, keep: r.keep, people: r.people, playing: r.used_at > now - IN_USE_MS && Boolean(r.file),
      ...(r.error || r.note ? { error: r.error || r.note } : {}),
      ...(r.shrinking === null ? {} : { shrinking: r.shrinking }),
      ...(r.known && r.state === 'ready' && r.kind !== 'zip' ? { src: srcOf(r) } : {}),
    })),
  };
}

// A film out of Libraries, playlists and Continue watching: everyone's, or
// everyone's but `keepFor`'s. A playlist that follows a Drive folder hides it.
async function outOfLibraries(env, copyId, keepFor) {
  const who = keepFor ?? -1;
  const theirs = `SELECT m.id FROM media m JOIN copy_links cl ON cl.kind = m.kind AND cl.ref = m.ref WHERE cl.copy_id = ?1 AND m.owner_id <> ?2`;
  await env.DB.prepare(`DELETE FROM watch_progress WHERE user_id <> ?2 AND media_key IN (SELECT 'drive:' || ref FROM copy_links WHERE copy_id = ?1 AND kind = 'drive_file')`).bind(copyId, who).run();
  // Out of other people's playlists even when the item in them is `keepFor`'s.
  await env.DB.prepare(`DELETE FROM library_items WHERE library_id IN (SELECT id FROM libraries WHERE owner_id <> ?2)
    AND media_id IN (SELECT m.id FROM media m JOIN copy_links cl ON cl.kind = m.kind AND cl.ref = m.ref WHERE cl.copy_id = ?1)`).bind(copyId, who).run();
  await env.DB.prepare(`DELETE FROM opened WHERE kind = 'media' AND item_id IN (${theirs})`).bind(copyId, who).run();
  await env.DB.prepare(`DELETE FROM library_items WHERE media_id IN (${theirs})`).bind(copyId, who).run();
  await env.DB.prepare(`DELETE FROM media WHERE id IN (${theirs})`).bind(copyId, who).run();
  const { results } = await env.DB.prepare(`SELECT DISTINCT l.id, l.hidden, cl.ref FROM copy_links cl JOIN drive_folders d ON instr(d.files, '"' || cl.ref || '"') > 0
    JOIN media m ON m.kind = 'drive_folder' AND m.ref = d.id JOIN library_items li ON li.media_id = m.id JOIN libraries l ON l.id = li.library_id
    WHERE cl.copy_id = ?1 AND cl.kind = 'drive_file' AND l.owner_id <> ?2`).bind(copyId, who).all();
  const hide = new Map();
  for (const r of results) {
    if (!hide.has(r.id)) { let was = []; try { was = JSON.parse(r.hidden) || []; } catch { /* none */ } hide.set(r.id, new Set(was)); }
    hide.get(r.id).add(`drive:${r.ref}`);
  }
  for (const [lib, set] of hide) await env.DB.prepare('UPDATE libraries SET hidden = ? WHERE id = ?').bind(JSON.stringify([...set]), lib).run();
}

/** Trusting someone, or not any more, changes how long the copies they have already stay. */
export async function setTrusted(env, uid, on) {
  const changed = await env.DB.prepare("UPDATE users SET trusted = ?1 WHERE id = ?2 AND role <> 'admin' AND trusted <> ?1 RETURNING id").bind(on ? 1 : 0, uid).first();
  if (!changed) return;
  await env.DB.prepare("UPDATE copies SET expires_at = expires_at + ? WHERE owner_id = ? AND keep = 'auto' AND expires_at IS NOT NULL AND state IN ('ready', 'part')")
    .bind((on ? 1 : -1) * 6 * DAY, uid).run();
}
/** When a finished copy goes, by who it was made for. */
export const goesAt = (row, now = Date.now()) => now + (row.trusted ? 7 * DAY : DAY);
