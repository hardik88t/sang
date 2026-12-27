// What the tests of film copies share: a Sang Worker with its database, a
// stand-in for the R2 bucket, Durable Objects with their alarms, the real
// converter, and a site that serves films (and can cut out partway).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sqlite = await import('node:sqlite').catch(() => null);
const has = (cmd) => spawnSync(cmd, ['-version'], { stdio: 'ignore' }).status === 0;
export const skip = { skip: (!sqlite && 'needs node:sqlite (Node 22+)') || (!(has('ffmpeg') && has('ffprobe')) && 'needs ffmpeg') };

const { default: worker, Copier, Room } = await import('../worker/src/index.js');

export function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

// As strict as R2 where it matters: parts of one size, 5 MB or more.
export class Bucket {
  files = new Map();
  uploads = new Map();
  async head(key) { const f = this.files.get(key); return f ? { key, size: f.bytes.length, httpEtag: `"${f.tag}"` } : null; }
  async get(key, { range } = {}) {
    const f = this.files.get(key);
    if (!f) return null;
    const bytes = range ? f.bytes.subarray(range.offset, range.length === undefined ? undefined : range.offset + range.length) : f.bytes;
    return { key, size: f.bytes.length, httpEtag: `"${f.tag}"`, body: new Response(bytes).body, arrayBuffer: async () => new Uint8Array(bytes).buffer };
  }
  async put(key, value) { this.files.set(key, { bytes: Buffer.from(await new Response(value).arrayBuffer()), tag: crypto.randomUUID(), at: new Date() }); }
  async delete(keys) { for (const k of [].concat(keys)) this.files.delete(k); }
  async list({ prefix = '' } = {}) {
    return { truncated: false, objects: [...this.files].filter(([k]) => k.startsWith(prefix)).map(([key, f]) => ({ key, size: f.bytes.length, uploaded: f.at })) };
  }
  async createMultipartUpload(key) { const uploadId = crypto.randomUUID(); this.uploads.set(uploadId, { key, parts: new Map() }); return this.resumeMultipartUpload(key, uploadId); }
  resumeMultipartUpload(key, uploadId) {
    const up = () => { const u = this.uploads.get(uploadId); if (!u || u.key !== key) throw new Error('NoSuchUpload'); return u; };
    return {
      key, uploadId,
      uploadPart: async (partNumber, value) => { const u = up(); const bytes = Buffer.from(await new Response(value).arrayBuffer()); const etag = `e${partNumber}-${bytes.length}`; u.parts.set(partNumber, { bytes, etag }); return { partNumber, etag }; },
      abort: async () => { this.uploads.delete(uploadId); },
      complete: async (parts) => {
        const u = up();
        const list = parts.map((p) => { const x = u.parts.get(p.partNumber); if (!x || x.etag !== p.etag) throw new Error('InvalidPart'); return x.bytes; });
        list.slice(0, -1).forEach((b) => { if (b.length !== list[0].length || b.length < 5 * 1024 * 1024) throw new Error('EntityTooSmall'); });
        if (list.at(-1).length > list[0].length) throw new Error('InvalidPart');
        this.files.set(key, { bytes: Buffer.concat(list), tag: uploadId, at: new Date() });
        this.uploads.delete(uploadId);
      },
    };
  }
}

// Durable Objects of one class: kept in memory, alarms on a timer.
function objects(make, live) {
  const all = new Map();
  return {
    all,
    idFromName: (n) => n,
    get: (name) => {
      if (!all.has(name)) {
        const kept = new Map();
        const o = {};
        let timer = null;
        o.state = {
          waitUntil: (p) => { live.add(p); p?.finally?.(() => live.delete(p)); },
          storage: {
            get: async (k) => structuredClone(kept.get(k)), put: async (k, v) => { kept.set(k, structuredClone(v)); }, delete: async (k) => kept.delete(k), deleteAll: async () => kept.clear(),
            getAlarm: async () => null,
            // Waits between tries are cut short.
            setAlarm: async (at) => { clearTimeout(timer); timer = setTimeout(() => { const p = o.it.alarm(); live.add(p); p.finally(() => live.delete(p)); }, Math.min(200, Math.max(0, at - Date.now()))); },
            deleteAlarm: async () => clearTimeout(timer),
          },
        };
        o.stop = () => clearTimeout(timer);
        o.it = make(o.state);
        all.set(name, o);
      }
      return { fetch: (r) => all.get(name).it.fetch(r) };
    },
  };
}

const listen = (server) => new Promise((r) => { server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)); });

export async function sang() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-copies-'));
  const db = new sqlite.DatabaseSync(':memory:');
  const migrations = path.join(root, 'worker', 'migrations');
  for (const f of fs.readdirSync(migrations).sort()) db.exec(fs.readFileSync(path.join(migrations, f), 'utf8'));
  const live = new Set();
  const env = { DB: d1(db), FILMS: new Bucket(), SANG_SETUP_CODE: 'setup', SANG_SIGNUPS: 'open', SANG_DRIVE_KEY: 'k' };
  env.ROOMS = objects((state) => new Room(state, env), live);
  env.COPIER = objects((state) => new Copier(state, env), live);

  // Sang itself, on a real address, because the converter calls it.
  const site = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const out = await worker.fetch(new Request(new URL(req.url, env.SANG_PUBLIC_URL), { method: req.method, headers: req.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }), env, { waitUntil() {} });
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  });
  env.SANG_PUBLIC_URL = await listen(site);

  // The site films come from: films[name] = { bytes, cut (after `later` ms), refuse, ranges, type, opens }.
  const films = {};
  const asked = [];
  const source = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const drive = /^\/files\/([\w-]+)$/.exec(u.pathname);
    const f = films[drive ? drive[1] : u.pathname.slice(1)];
    asked.push({ path: u.pathname, range: req.headers.range });
    if (!f || f.refuse) { res.writeHead(f?.refuse || 404); return res.end(); }
    if (drive && u.searchParams.get('alt') !== 'media') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ name: f.name || 'Clip.mp4', mimeType: 'video/mp4', size: String(f.bytes.length), md5Checksum: 'abc' }));
    }
    if (f.opens !== undefined && f.opens-- <= 0) { res.writeHead(403); return res.end(); }
    // Behaviour of a host: `wholeFile` (open-ended ranges get the whole file, 200); `log` notes every ranged request (when, from where, how it was answered).
    // `tooMany`: the next n requests from the second part on are told to slow down (429).
    // `crawl`: every nth request from the second part on is sent at a crawl, about 0.2 MB/s.
    const at = Number(/^bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
    const entry = f.log && { t: Date.now(), at, status: 206 };
    if (f.log) f.log.push(entry);
    if (f.tooMany > 0 && at >= 8 * 1024 * 1024) { f.tooMany--; entry.status = 429; res.writeHead(429); return res.end('<Error><Code>SlowDown</Code></Error>'); }
    const crawl = f.crawl && at >= 8 * 1024 * 1024 && (f.nth = (f.nth || 0) + 1) % f.crawl === 0;
    const last = f.ranges !== false && /^bytes=-(\d+)$/.exec(req.headers.range || '');     // the end of the file, as a zip is read
    let m = f.ranges !== false && (/^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '') || (last && [0, String(Math.max(0, f.bytes.length - Number(last[1]))), '']));
    if (f.wholeFile && m && !m[2] && !last) m = false;     // "from here to the end" is answered with the whole file, as a host that streams does
    const from = m ? Number(m[1]) : 0;
    const to = m && m[2] ? Math.min(Number(m[2]), f.bytes.length - 1) : f.bytes.length - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': f.type || 'video/mp4', 'Content-Length': to - from + 1, ...(m ? { 'Content-Range': `bytes ${from}-${to}/${f.bytes.length}` } : {}), ...(f.ranges === false ? {} : { 'Accept-Ranges': 'bytes' }) });
    // Cuts out at byte `cut`, and then the link is dead.
    if (f.cut && to >= f.cut && to - from > 100_000) {
      const over = () => setTimeout(() => { if (!f.flaky) f.refuse = 403; else f.cut = 0; res.destroy(); }, f.later || 50);
      if (f.cut > from) res.write(f.bytes.subarray(from, f.cut), over);     // once it's read that far
      else over();
      return undefined;
    }
    if (crawl) {
      entry.status = 'slow';
      let sent = from;
      const drip = setInterval(() => {
        if (res.destroyed || sent > to) { clearInterval(drip); return; }
        res.write(f.bytes.subarray(sent, Math.min(sent += 20_000, to + 1)));
        if (sent > to) { clearInterval(drip); res.end(); }
      }, 100);
      res.on('close', () => clearInterval(drip));
      return undefined;
    }
    return res.end(f.bytes.subarray(from, to + 1));
  });
  const from = await listen(source);
  env.SANG_DRIVE_API = from;

  // The converter as a plain process, or its real container when one is running (see .github/workflows).
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const real = process.env.SANG_TEST_CONVERTER_URL;
  let converter = null;
  const start = async () => {
    if (real) return;
    converter = spawn(process.execPath, [path.join(root, 'converter', 'server.mjs')], { env: { ...process.env, PORT: port, WORK_DIR: dir, PART_MB: '5' }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((r) => { converter.stdout.once('data', r); });
  };
  await start();
  env.SANG_CONVERTER_URL = real || `http://127.0.0.1:${port}`;

  const call = (user, method, url, body) => worker.fetch(new Request(new URL(url, env.SANG_PUBLIC_URL), {
    method, headers: { ...(user ? { Cookie: user.cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, { waitUntil: (p) => live.add(p) });
  const user = async (username) => {
    const res = await call(null, 'POST', '/api/auth/signup', { username, password: 'long enough', code: 'setup' });
    return { id: db.prepare('SELECT id FROM users WHERE username = ?').get(username).id, username, cookie: res.headers.get('Set-Cookie').split(';')[0] };
  };
  const json = async (...a) => { const r = await call(...a); return { status: r.status, body: await r.json() }; };
  const row = (id) => db.prepare('SELECT * FROM copies WHERE id = ?').get(id);
  const until = async (check, ms = 40_000) => {
    for (const end = Date.now() + ms; ;) {
      const got = check();
      if (got) return got;
      if (Date.now() > end) throw new Error(`Waited too long. Copies: ${JSON.stringify(db.prepare('SELECT id, state, pct, error, got, size FROM copies').all())}`);
      await new Promise((r) => { setTimeout(r, 50); });
    }
  };
  const link = (name) => `${from}/${name}`;
  return {
    env, db, films, asked, from, call, user, worker, json, row, link,
    serve: (name, bytes, more = {}) => { films[name] = { bytes, ...more }; return link(name); },
    save: async (who, url) => (await json(who, 'POST', '/api/copies', { link: url })).body.copy,
    ready: (id, state = 'ready') => until(() => { const r = row(id); return r?.state === state && r; }),
    room: (id) => db.exec(`INSERT INTO rooms (id, name, owner_id, created_at, last_used_at) SELECT '${id}', '${id}', id, 1, 1 FROM users WHERE username = 'asha'`),
    count: () => db.prepare('SELECT COUNT(*) AS n FROM copies').get().n,
    until,
    // A stopped copy's container is gone at once. The tests have one converter for all, so it starts over instead.
    async newConverter() {
      if (!converter) return;
      const gone = new Promise((r) => { converter.once('exit', r); });
      converter.kill('SIGKILL');
      await gone;
      await start();
    },
    // A person in a room, as its Durable Object sees them.
    enter(roomId, who) {
      const seen = [];
      const ws = { send: (m) => seen.push(JSON.parse(m)), close() {} };
      env.ROOMS.get(roomId);
      const room = env.ROOMS.all.get(roomId).it;
      const me = { id: room.nextId++, address: '1.1.1.1', kind: 'internet', account: who.username };
      const ready = room.load(roomId, roomId).then(() => { room.engine.connect(room.room, ws, me); return room.webSocketMessage(ws, JSON.stringify({ type: 'hello', name: who.username })); });
      return {
        seen, room, say: async (m) => { await ready; return room.webSocketMessage(ws, JSON.stringify(m)); },
        state: () => seen.findLast((m) => m.type === 'state'),
        copy: () => seen.findLast((m) => m.type === 'copy' || m.type === 'state'),
        chat: () => seen.filter((m) => m.type === 'chat').map((m) => m.text),
      };
    },
    async stop() {
      for (const ns of [env.ROOMS, env.COPIER]) for (const o of ns.all.values()) { o.it.stopped = true; o.stop(); }
      let timer;
      await Promise.race([Promise.allSettled([...live]), new Promise((r) => { timer = setTimeout(r, 3000); })]);
      clearTimeout(timer);
      for (const o of env.ROOMS.all.values()) { clearTimeout(o.it.saving); clearTimeout(o.it.summary?.timer); }
      converter?.kill('SIGKILL');
      for (const s of [site, source]) { s.closeAllConnections(); s.close(); }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

const ff = (args) => { const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]); if (r.status) throw new Error(String(r.stderr)); };

/** How long film.mkv is, in seconds. */
export const FILM_S = 30;

/** Films to copy, each made when it's first asked for. film.mkv: short, with Dolby and AAC sound. ten.mkv: the same over
 * ten minutes long, with only a minute of Dolby in it, because making sound again is what takes the time. end.mp4 and
 * start.mp4: that one as MP4s, with their list at the end or the start. */
export function makeFilms() {
  const made = {};
  const make = (name, args) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-films-'));
    const at = (n) => path.join(dir, n);
    try { args(at); return fs.readFileSync(at(name)); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  const tone = (f, d) => ['-f', 'lavfi', '-i', `sine=f=${f}:r=8000:d=${d}`];
  const both = ['-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '1', '-g', '8', '-c:a:0', 'ac3', '-ar:a:0', '32000', '-metadata:s:a:0', 'language=hin', '-metadata:s:a:1', 'language=eng'];
  const how = {
    'film.mkv': (at) => ff(['-f', 'lavfi', '-i', `testsrc2=s=640x360:r=12:d=${FILM_S}`, ...tone(300, FILM_S), ...tone(600, FILM_S), ...both, '-c:a:1', 'aac', at('film.mkv')]),
    'ten.mkv': (at) => {
      ff([...tone(600, 64), '-c:a', 'aac', at('tone.mka')]);
      ff(['-f', 'lavfi', '-i', 'testsrc2=s=240x136:r=3:d=800', ...tone(300, 60), '-stream_loop', '-1', '-t', '800', '-i', at('tone.mka'), ...both, '-c:a:1', 'copy', at('ten.mkv')]);
    },
    'end.mp4': (at) => { fs.writeFileSync(at('ten.mkv'), film('ten.mkv')); ff(['-i', at('ten.mkv'), '-map', '0:v', '-map', '0:a:1', '-c', 'copy', at('end.mp4')]); },
    'start.mp4': (at) => { fs.writeFileSync(at('end.mp4'), film('end.mp4')); ff(['-i', at('end.mp4'), '-c', 'copy', '-movflags', '+faststart', at('start.mp4')]); },
  };
  const film = (name) => (made[name] ??= make(name, how[name]));
  return Object.defineProperties({}, Object.fromEntries(Object.keys(how).map((name) => [name, { get: () => film(name) }])));
}

/** 25 minutes of very many, very small pictures: its list of what's where takes more room than a part (5 MB here). */
export const LONG_S = 1500;
export function makeLong() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-long-'));
  const at = (n) => path.join(dir, n);
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=64x64:r=240:d=10', '-f', 'lavfi', '-i', 'anoisesrc=r=48000:d=10:a=0.01', '-ac', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-x264-params', 'bframes=2:b-adapt=0:scenecut=0', '-crf', '40', '-c:a', 'aac', '-b:a', '16k', at('piece.mkv')]);
  ff(['-stream_loop', '-1', '-i', at('piece.mkv'), '-t', String(LONG_S), '-map', '0', '-c', 'copy', at('long.mkv')]);
  const out = fs.readFileSync(at('long.mkv'));
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

/** The same film as a stream in pieces: { 'big/list.m3u8': bytes, … } in two sizes, with pieces that don't say what they are. */
export function makeStream() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-stream-'));
  for (const [name, size] of [['small', '160x90'], ['big', '320x180']]) {
    fs.mkdirSync(path.join(dir, name));
    ff(['-f', 'lavfi', '-i', `testsrc2=s=${size}:r=5:d=20`, '-f', 'lavfi', '-i', 'sine=f=300:r=8000:d=20', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '10', '-c:a', 'aac',
      '-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod', '-hls_segment_filename', path.join(dir, name, 'p%d.jpg'), path.join(dir, name, 'list.m3u8')]);
  }
  const out = Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((n) => n.includes('.')).map((n) => [n, fs.readFileSync(path.join(dir, n))]));
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

// The same film with a few of its first bytes changed is another film.
let n = 0;
export const another = (bytes) => {
  const b = Buffer.from(bytes);
  if (b.toString('latin1', 4, 8) === 'ftyp') b.writeUInt32BE(++n, 12);      // its "minor version", which nothing reads
  else b.write(`x${String(++n).padStart(6, '0')}`, b.indexOf('Lavf'));
  return b;
};

export const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function probe(bytes) {
  const file = path.join(os.tmpdir(), `sang-probe-${process.pid}-${Math.random().toString(36).slice(2)}.mp4`);
  fs.writeFileSync(file, bytes);
  try { return JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).stdout); } finally { fs.rmSync(file); }
}
