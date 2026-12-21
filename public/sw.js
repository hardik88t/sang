// Keeps Sang's pages on the device, so it opens with no connection (to watch
// a saved film on your own), and makes the app installable. Pages come from
// the server when it answers within a few seconds, else from the device.
// The movie list and the WebSocket always go straight to the server.
//
// Films the <video> plays go through here: every piece the player asks for is
// read from this device's saved copy when it is there (filmstore.js), and
// otherwise fetched, handed to the player as it arrives, and saved. The page
// saves the rest of the film in the background (saver.js), so once it's all
// saved the player reads only from the device, with nothing to switch over.
importScripts('/filmstore.js');
const F = self.SangFilms;
const CACHE = 'sang-v29';
const SHELL = ['/', '/index.html', '/home.js', '/install.js', '/app.js', '/voice.js', '/call.js', '/yt.js', '/saver.js', '/saved.js', '/toast.js', '/filmstore.js', '/theme.js', '/prefs.js', '/names.js', '/icons.js', '/shell.js', '/prepare.js', '/avatar.js', '/admin.js', '/vendor/hls.min.js', '/style.css', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'];
const films = new BroadcastChannel('sang-films');

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith('watch-party-') || k.startsWith('sang-v')) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// A film the player reads: a file from the movies folder, or a Drive file
// fetched straight from Google.
// On the PC itself (localhost) the film is right there: nothing to save.
function filmKey(req, url) {
  if (req.destination !== 'video' && req.destination !== 'audio') return null;
  if (location.hostname === 'localhost') return null;
  if (url.origin === location.origin && url.pathname.startsWith('/media/')) return url.pathname;
  if (url.origin === 'https://www.googleapis.com' && /^\/drive\/v3\/files\/[\w-]+$/.test(url.pathname) && url.searchParams.get('alt') === 'media') return url.href;
  return null;
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const film = filmKey(e.request, url);
  if (film) return e.respondWith(serveFilm(e.request, film));
  if (url.origin !== location.origin) return;
  // Subtitles: a saved film keeps its own (saver.js), for when the server can't be reached.
  if (url.pathname.startsWith('/media/') && e.request.destination === 'track') return e.respondWith(serverOr(e.request, () => caches.match(e.request)));
  if (/^\/(media|link|api|thumb)\//.test(url.pathname) || url.pathname === '/ws' || url.pathname === '/share') return;
  // Network first, so a restarted server with new code is picked up at once.
  // Offline, a room page falls back to the room shell (it's the same for
  // every room), whatever its ?query.
  e.respondWith(serverOr(e.request, async () => (await caches.match(e.request, { ignoreSearch: true }))
    || (url.pathname.startsWith('/r/') ? caches.match('/index.html') : undefined), true));
});

// The server's answer, or the device's copy (fallback()) when the server
// fails, or is slow to answer: with Tailscale up but the PC away, a request
// can hang for a minute. A late answer from the server still refreshes the copy.
const SLOW = 3500;
let downUntil = 0;             // the server failed us lately: go straight to the device's copy
function serverOr(req, fallback, keep = false) {
  const net = fetch(req).then((res) => {
    downUntil = 0;
    if (keep && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  const down = () => { downUntil = Date.now() + 30000; };
  return new Promise((resolve) => {
    let done = false;
    const finish = (res) => { if (!done && res) { done = true; resolve(res); } };
    const useCopy = async () => finish(await fallback());
    const timer = setTimeout(() => { down(); useCopy(); }, Date.now() < downUntil ? 0 : SLOW);
    net.then((res) => { clearTimeout(timer); finish(res); }, async () => {
      clearTimeout(timer);
      down();
      finish((await fallback()) || Response.error());
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Fatal extends Error {}

// One piece, from the saved copy or the network: { meta, body }. On the
// network path the body streams to the player as it arrives and the piece is
// saved once it is all there; the lock is held until then.
function pieceOnce(key, cache, meta, n) {
  return new Promise((resolve, reject) => {
    F.withLock(F.lockName(key, n), async () => {
      try {
        if (meta) {
          const hit = await cache.match(F.chunkKey(n));
          if (hit) return resolve({ meta, body: hit.body });
        }
        const start = n * F.CHUNK;
        const end = start + (meta ? F.chunkLen(meta, n) : F.CHUNK) - 1;
        const ctl = new AbortController();
        const dog = F.watchdog(ctl);
        const res = await fetch(key, { headers: { Range: `bytes=${start}-${end}` }, cache: 'no-store', signal: ctl.signal });
        dog.poke();
        if (res.status !== 206) { dog.stop(); throw new Fatal(`HTTP ${res.status}`); }
        const got = F.fromResponse(res, meta);
        if (!got) throw new Fatal('no size or ETag');
        if (!meta || meta.etag !== got.etag) meta = await F.adopt(cache, got);
        const [player, store] = res.body.tee();
        resolve({ meta, body: player });
        // Read the copy to save here, so a silent connection is noticed (the
        // abort then errors the player's copy too, and it fetches the piece again).
        const parts = [];
        const reader = store.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            dog.poke();
            parts.push(value);
          }
        } finally { dog.stop(); }
        const bytes = await new Blob(parts).arrayBuffer();
        if (bytes.byteLength === F.chunkLen(meta, n)) {
          await F.putChunk(cache, n, bytes);
          films.postMessage({ key, stored: n });
        }
      } catch (err) {
        reject(err);                  // after resolve() this changes nothing
      }
    }).catch(reject);
  });
}

// Keep trying while the player still wants it: a dropped connection is waited out.
async function piece(key, cache, meta, n, alive, tries = Infinity) {
  for (let i = 0; ; i++) {
    try {
      return await pieceOnce(key, cache, meta, n);
    } catch (err) {
      if (err instanceof Fatal || i + 1 >= tries || !alive()) throw err;
      await sleep(Math.min(500 * 2 ** i, 5000));
      meta = (await F.readMeta(cache)) || meta;
    }
  }
}

// Straight from the server, re-wrapped: Chrome stops a video ("data source
// error") whose parts reach it partly as the service worker's own responses
// and partly as the network's, so every part comes the same way.
async function direct(req) {
  const res = await fetch(req);
  const headers = new Headers();
  for (const h of ['content-type', 'content-range', 'content-length', 'accept-ranges', 'etag']) if (res.headers.has(h)) headers.set(h, res.headers.get(h));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function serveFilm(req, key) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('Range') || 'bytes=0-');
  if (!range) return direct(req);
  let cache, first, meta;
  let pos = Number(range[1]);
  try {
    cache = await caches.open(F.cacheName(key));
    meta = await F.readMeta(cache);
    if (meta && pos >= meta.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.size}` } });
    first = await piece(key, cache, meta, Math.floor(pos / F.CHUNK), () => true, 3);
    meta = first.meta;
  } catch {
    return direct(req);         // the player gets the server's own answer (or error)
  }
  if (pos >= meta.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.size}` } });
  const end = range[2] === '' ? meta.size - 1 : Math.min(Number(range[2]), meta.size - 1);
  const from = pos;

  let closed = false;
  let reader = first.body.getReader();
  let skip = pos - Math.floor(pos / F.CHUNK) * F.CHUNK;
  films.postMessage({ key, reading: Math.floor(pos / F.CHUNK) });

  const body = new ReadableStream({
    async pull(ctrl) {
      for (;;) {
        if (pos > end) {
          reader?.cancel().catch(() => {});
          return ctrl.close();
        }
        if (!reader) {
          const n = Math.floor(pos / F.CHUNK);
          skip = pos - n * F.CHUNK;
          films.postMessage({ key, reading: n });
          const p = await piece(key, cache, meta, n, () => !closed);
          if (p.meta.etag !== meta.etag) throw new Error('The file changed while playing');
          reader = p.body.getReader();
        }
        let r;
        try {
          r = await reader.read();
        } catch {
          reader = null;              // the connection dropped mid-piece: fetch it again
          await sleep(500);
          continue;
        }
        if (r.done) { reader = null; continue; }
        let v = r.value;
        if (skip) {
          if (v.byteLength <= skip) { skip -= v.byteLength; continue; }
          v = v.subarray(skip);
          skip = 0;
        }
        if (v.byteLength > end - pos + 1) v = v.subarray(0, end - pos + 1);
        pos += v.byteLength;
        return ctrl.enqueue(v);
      }
    },
    cancel() {
      closed = true;
      reader?.cancel().catch(() => {});
    },
  });

  const headers = {
    'Content-Type': meta.type,
    'Content-Length': String(end - from + 1),
    'Accept-Ranges': 'bytes',
  };
  if (!req.headers.has('Range')) return new Response(body, { status: 200, headers });
  headers['Content-Range'] = `bytes ${from}-${end}/${meta.size}`;
  return new Response(body, { status: 206, headers });
}
