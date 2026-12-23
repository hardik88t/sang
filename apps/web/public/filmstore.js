// Films saved on this device, shared by the service worker (which plays from
// them) and the page (which fills them in the background; see saver.js).
//
// Each film is one Cache Storage cache, "sang-film:<path>", holding its meta
// (size, ETag, type) and the film in 1 MiB pieces. A piece is only ever
// written whole, so after a dropped connection the saving goes on from the
// first missing piece: nothing already saved is fetched again.
//
// Whoever fetches a piece holds a Web Lock named after it, so the player and
// the background saver never download the same bytes twice.
//
// A classic script (the service worker loads it with importScripts); the page
// imports it for its side effect.
self.SangFilms = (() => {
  const CHUNK = 1024 * 1024;
  const PREFIX = 'sang-film:';
  const META = '/__sang/meta';
  const KEPT = '/__sang/kept';
  const chunkKey = (n) => `/__sang/c/${n}`;

  const cacheName = (path) => PREFIX + path;
  const lockName = (path, n) => `sang:${path}:${n}`;
  const chunks = (meta) => Math.ceil(meta.size / CHUNK);
  const chunkLen = (meta, n) => Math.min(CHUNK, meta.size - n * CHUNK);

  async function readMeta(cache) {
    const res = await cache.match(META);
    return res ? res.json() : null;
  }

  async function writeMeta(cache, meta) {
    await cache.put(META, new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
    return meta;
  }

  // Size, ETag and type from a 206 (Content-Range) or a HEAD/200 (Content-Length).
  // Google Drive sends no ETag and hides Content-Range from scripts, so for
  // it they come from what the server told the page (`known`, see prime).
  function fromResponse(res, known = null) {
    const cr = /\/(\d+)$/.exec(res.headers.get('Content-Range') || '');
    const size = cr ? Number(cr[1]) : res.status === 200 ? Number(res.headers.get('Content-Length')) : known?.size;
    const etag = res.headers.get('ETag') || known?.etag;
    if (!Number.isFinite(size) || size <= 0 || !etag) return null;
    return { size, etag, type: res.headers.get('Content-Type') || known?.type || 'video/mp4' };
  }

  // Take on what the server says the file is now. A different ETag means a
  // different file, so every piece of the old one goes.
  async function adopt(cache, got) {
    const old = await readMeta(cache);
    if (old && old.etag === got.etag) return old;
    if (old) for (const req of await cache.keys()) if (new URL(req.url).pathname !== KEPT) await cache.delete(req);
    return writeMeta(cache, { ...got, used: Date.now() });
  }

  // Record a film's size and version before the player asks for it, for
  // sources whose answers don't carry them (Google Drive).
  async function prime(key, got) {
    return adopt(await caches.open(cacheName(key)), got);
  }

  // A film downloaded by hand: only its owner deletes it, never the cleanup.
  // Beside the meta, so nothing that rewrites the meta can lose it.
  const keep = async (key) => (await caches.open(cacheName(key))).put(KEPT, new Response('1'));
  const isKept = async (cache) => Boolean(await cache.match(KEPT));

  const putChunk = (cache, n, bytes) => cache.put(chunkKey(n), new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }));

  // Hold a lock while fn runs. Without Web Locks fn just runs (the only cost
  // is a piece sometimes fetched twice).
  function withLock(name, fn) {
    return self.navigator.locks ? self.navigator.locks.request(name, fn) : fn();
  }

  // Take the lock if nobody holds it: resolves to a release function, or null.
  function tryLock(name) {
    if (!self.navigator.locks) return Promise.resolve(() => {});
    return new Promise((resolve) => {
      self.navigator.locks.request(name, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise((release) => resolve(release));
      }).catch(() => resolve(null));
    });
  }

  // How many pieces of a film are saved.
  async function count(cache) {
    let n = 0;
    for (const req of await cache.keys()) if (/\/__sang\/c\/\d+$/.test(new URL(req.url).pathname)) n++;
    return n;
  }

  // What the page needs to play a film with no server to ask (title, kind,
  // subtitles, which room it was in): kept in its meta.
  async function setInfo(key, info) {
    const cache = await caches.open(cacheName(key));
    const meta = await readMeta(cache);
    if (meta) await writeMeta(cache, { ...meta, info, used: Date.now() });
  }

  // Every saved film: { name, path, meta }.
  async function list() {
    const out = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith(PREFIX)) continue;
      const meta = await readMeta(await caches.open(name)).catch(() => null);
      out.push({ name, path: name.slice(PREFIX.length), meta });
    }
    return out;
  }

  // A request that has gone silent this long is dead: a dropped hotspot or a
  // NAT that forgot the connection sends no error, so without this it would
  // wait forever. watchdog(ctl) aborts ctl unless poke() is called in time.
  const SILENT_MS = 15000;
  function watchdog(ctl) {
    let t = setTimeout(() => ctl.abort(), SILENT_MS);
    return {
      poke() { clearTimeout(t); t = setTimeout(() => ctl.abort(), SILENT_MS); },
      stop() { clearTimeout(t); },
    };
  }

  return { CHUNK, META, watchdog, chunkKey, cacheName, lockName, chunks, chunkLen, readMeta, writeMeta, fromResponse, adopt, prime, putChunk, withLock, tryLock, count, setInfo, keep, isKept, list };
})();
