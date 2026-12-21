// Sang PWA Service Worker: offline app shell + chunked saved film serving.
importScripts('/filmstore.js');
const F = self.SangFilms;
const CACHE = 'sang-spa-v7';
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
  if (url.origin === 'https://www.googleapis.com' && /^\/drive\/v3\/files\/[\w-]+$/.test(url.pathname) && url.searchParams.get('alt') === 'media') return url.href;
  return null;
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const film = filmKey(e.request, url);
  if (film) return e.respondWith(serveFilm(e.request, film));
  if (url.origin !== location.origin) return;
  if (/^\/(media|link|api|thumb)\//.test(url.pathname) || url.pathname === '/ws' || url.pathname === '/share') return;

  // Network-first for SPA navigations & Vite assets; fall back to cached copy or /index.html offline.
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname === '/' || url.pathname === '/index.html')) {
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

async function serveFilm(req, key) {
  try {
    const cache = await caches.open(F.cacheName(key));
    const meta = await F.readMeta(cache);
    const range = req.headers.get('Range');
    if (!meta || !range) return fetch(req);
    const m = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (!m) return fetch(req);
    const start = Number(m[1]);
    const n = Math.floor(start / F.CHUNK);
    films.postMessage({ key, reading: n });
    const end = m[2] ? Math.min(Number(m[2]), meta.size - 1) : Math.min((n + 1) * F.CHUNK - 1, meta.size - 1);
    if (Math.floor(end / F.CHUNK) === n) {
      const cached = await cache.match(F.chunkKey(n));
      if (cached) {
        const buf = await cached.arrayBuffer();
        const off = start - n * F.CHUNK;
        const slice = buf.slice(off, off + (end - start + 1));
        return new Response(slice, {
          status: 206,
          headers: {
            'Content-Type': meta.type || 'video/mp4',
            'Content-Range': `bytes ${start}-${end}/${meta.size}`,
            'Content-Length': String(slice.byteLength),
            'Accept-Ranges': 'bytes',
          },
        });
      }
    }
  } catch { /* fall back to network */ }
  return fetch(req);
}
