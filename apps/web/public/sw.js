// Sang PWA Service Worker: offline app shell + full locked/teed saved film serving.
// Restores 9b8017d's rock-solid serveFilm pipeline:
// - Every <video> piece goes through SangFilms Web Locks + Cache Storage so player and
//   background saver NEVER download the same bytes twice from Google Drive.
// - Every piece is returned consistently (re-wrapped on direct fallback) so Chrome never
//   raises false "data source / codec not supported" errors from mixed SW/network responses.
importScripts('/filmstore.js');
const F = self.SangFilms;
const CACHE = 'sang-spa-v19';
const films = new BroadcastChannel('sang-films');

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(['/', '/index.html', '/manifest.webmanifest', '/filmstore.js', '/icons/icon.svg', '/icons/icon-192.png']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith('watch-party-') || k.startsWith('sang-v') || k.startsWith('sang-spa-')) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function filmKey(req, url) {
  if (req.destination !== 'video' && req.destination !== 'audio') return null;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') return null;
  if (url.origin === location.origin && url.pathname.startsWith('/media/')) return url.pathname;
  // Sang's own copy of a film. One that stopped partway has ?part, and isn't kept.
  if (url.origin === location.origin && url.pathname.startsWith('/copies/') && !url.search) return url.pathname;
  if (url.origin === 'https://www.googleapis.com' && /^\/drive\/v3\/files\/[\w-]+$/.test(url.pathname) && url.searchParams.get('alt') === 'media') {
    return url.href;
  }
  return null;
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const film = filmKey(e.request, url);
  if (film) return e.respondWith(serveFilm(e.request, film));
  if (url.origin !== location.origin) return;
  if (url.pathname === '/save-film') return e.respondWith(saveFilm(e, url.searchParams));
  if (/^\/(media|link|api|thumb|copies)\//.test(url.pathname) || url.pathname === '/ws' || url.pathname === '/share') return;

  // Network-first for SPA navigations & Vite assets; fall back to cached copy or /index.html offline.
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/vendor/') || url.pathname === '/' || url.pathname === '/index.html')) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    } catch {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      if (e.request.mode === 'navigate') return (await caches.match('/index.html')) || Response.error();
      return Response.error();
    }
  })());
});

// A saved film as a download, read from its pieces: nothing comes from the
// internet (lib/copies.ts asks for it, in a hidden frame).
async function saveFilm(e, asked) {
  const id = asked.get('id');
  const news = new BroadcastChannel('sang-save-film');
  const tell = (state) => news.postMessage({ id, state });
  const cache = await caches.open(F.cacheName(asked.get('key') || ''));
  const meta = await F.readMeta(cache);
  if (!meta || await F.count(cache) < F.chunks(meta)) {
    tell('failed');
    return new Response(null, { status: 204 });
  }
  let n = 0;
  let over;
  e.waitUntil(new Promise((r) => { over = r; }));
  const body = new ReadableStream({
    async pull(ctrl) {
      if (n >= F.chunks(meta)) { ctrl.close(); tell('done'); return over(); }
      const hit = await cache.match(F.chunkKey(n));
      if (!hit) { tell('failed'); over(); throw new Error('A piece is missing'); }
      n++;
      ctrl.enqueue(new Uint8Array(await hit.arrayBuffer()));
    },
    cancel() { over(); },
  });
  tell('started');
  const name = asked.get('name') || 'Film.mp4';
  return new Response(body, {
    headers: {
      'Content-Type': meta.type || 'video/mp4',
      'Content-Length': String(meta.size),
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["%\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}
// Being asked keeps this worker going while a film is on its way out.
self.addEventListener('message', (e) => { if (e.data?.saving) e.waitUntil(sleep(9000)); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Fatal extends Error {}

// Films this device had no space left for, and when that was noticed.
const full = new Map();
const isFull = (key) => Date.now() - (full.get(key) || 0) < 10 * 60_000;

// One piece from Cache Storage or network (under Web Lock so player & saver never double-fetch!).
function pieceOnce(key, cache, meta, n) {
  return new Promise((resolve, reject) => {
    F.withLock(F.lockName(key, n), async () => {
      try {
        const hit = await cache.match(F.chunkKey(n));
        if (hit) {
          const fresh = (await F.readMeta(cache)) || meta;
          if (!fresh) throw new Fatal('missing meta');
          resolve({ meta: fresh, body: hit.body });
          return;
        }
        const from = n * F.CHUNK;
        const to = meta ? Math.min(from + F.CHUNK - 1, meta.size - 1) : from + F.CHUNK - 1;
        const ctl = new AbortController();
        const dog = F.watchdog(ctl);
        const res = await fetch(key, {
          headers: { Range: `bytes=${from}-${to}` },
          signal: ctl.signal,
          cache: 'no-store',
        });
        dog.poke();
        if (res.status === 403 || res.status === 404 || res.status === 410 || res.status === 416 || res.status === 429) {
          dog.stop();
          throw new Fatal(`HTTP ${res.status}`);
        }
        if (res.status !== 206 && res.status !== 200) {
          dog.stop();
          throw new Error(`HTTP ${res.status}`);
        }
        const got = F.fromResponse(res, meta);
        if (!got) {
          dog.stop();
          throw new Fatal('no size or ETag');
        }
        if (!meta || meta.etag !== got.etag) meta = await F.adopt(cache, got);
        if (!res.body) {
          dog.stop();
          throw new Fatal('empty body');
        }
        const [player, store] = res.body.tee();
        resolve({ meta, body: player });
        const parts = [];
        const reader = store.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            dog.poke();
            parts.push(value);
          }
        } finally {
          dog.stop();
        }
        const bytes = await new Blob(parts).arrayBuffer();
        if (bytes.byteLength === F.chunkLen(meta, n)) {
          await F.putChunk(cache, n, bytes);
          films.postMessage({ key, stored: n });
        }
      } catch (err) {
        if (err?.name === 'QuotaExceededError') full.set(key, Date.now());
        reject(err);
      }
    }).catch(reject);
  });
}

// While the film is playing, a network gap of up to about a minute and a half is waited out.
async function piece(key, cache, meta, n, alive, tries = 20) {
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

// No space to keep pieces: the rest of the film in one long request, read as the
// player needs it. A new request for each piece is too slow for a big film.
async function longRead(key, meta, from, to) {
  const ctl = new AbortController();
  const quiet = async (fn) => {
    const dog = F.watchdog(ctl);
    try { return await fn(); } finally { dog.stop(); }
  };
  const res = await quiet(() => fetch(key, { headers: { Range: `bytes=${from}-${to}` }, signal: ctl.signal, cache: 'no-store' }));
  const got = res.status === 206 && res.body && F.fromResponse(res, meta);
  if (!got || got.etag !== meta.etag) {
    ctl.abort();
    throw new Error(`HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  // Only a read the player waits for can go silent: a player with enough reads nothing.
  return { read: () => quiet(() => reader.read()), cancel: async () => ctl.abort() };
}

// Re-wrap direct network responses so Chrome never mixes SW and raw-network responses.
async function direct(req) {
  const res = await fetch(req);
  // A no-cors media request (Drive) answers opaque (status 0): it can't be
  // re-wrapped, since new Response() refuses status 0, so hand it on as it is.
  if (res.type === 'opaque' || res.status === 0) return res;
  const headers = new Headers();
  for (const h of ['content-type', 'content-range', 'content-length', 'accept-ranges', 'etag']) {
    if (res.headers.has(h)) headers.set(h, res.headers.get(h));
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function serveFilm(req, key) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('Range') || 'bytes=0-');
  if (!range) return direct(req);
  let cache;
  let first;
  let meta;
  let pos = Number(range[1]);
  try {
    cache = await caches.open(F.cacheName(key));
    meta = await F.readMeta(cache);
    if (meta && pos >= meta.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.size}` } });
    }
    first = await piece(key, cache, meta, Math.floor(pos / F.CHUNK), () => true, 3);
    meta = first.meta;
  } catch {
    return direct(req);
  }
  if (pos >= meta.size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.size}` } });
  }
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
          if (isFull(key) && !(await cache.match(F.chunkKey(n)))) {
            reader = await longRead(key, meta, pos, end).catch(() => null);
            if (reader) skip = 0;
            if (closed) return void reader?.cancel();
          }
          if (!reader) {
            const p = await piece(key, cache, meta, n, () => !closed);
            if (p.meta.etag !== meta.etag) throw new Error('The file changed while playing');
            reader = p.body.getReader();
          }
        }
        let r;
        try {
          r = await reader.read();
        } catch {
          reader = null;
          await sleep(500);
          continue;
        }
        if (r.done) {
          reader = null;
          continue;
        }
        let v = r.value;
        if (skip) {
          if (v.byteLength <= skip) {
            skip -= v.byteLength;
            continue;
          }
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
    'Content-Type': meta.type || 'video/mp4',
    'Content-Length': String(end - from + 1),
    'Accept-Ranges': 'bytes',
  };
  if (!req.headers.has('Range')) return new Response(body, { status: 200, headers });
  headers['Content-Range'] = `bytes ${from}-${end}/${meta.size}`;
  return new Response(body, { status: 206, headers });
}
