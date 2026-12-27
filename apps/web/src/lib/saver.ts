// Background film saver using SangFilms (filmstore.js) + Cache Storage + OPFS.
// - Fetches in one long request from the first missing piece, never one request
//   per piece. Drive films keep ~200 MB ready ahead (the whole film in Full mode),
//   and saving stops at the first 403 so a refusal is never hammered.
// - Shares Web Locks + BroadcastChannel with sw.js so the player and the saver
//   never fetch the same bytes twice; a seek restarts the saver at the new spot.
// - Any saved film (Cache Storage or an OPFS-prepared MP4) can be read back as a
//   local Blob, to play or share peer-to-peer even when Drive is down.
import { deviceSaveData } from './prefs';
import { deletePreparedFilm, getPreparedFilm, keepPreparedFilm, listPreparedFilms } from './prepare';

export interface SangFilmMeta {
  size: number;
  type: string;
  etag: string;
  used?: number;
  duration?: number;
  info?: unknown;
}

interface SangFilmsGlobal {
  CHUNK: number;
  cacheName: (key: string) => string;
  chunkKey: (n: number) => string;
  chunks: (meta: SangFilmMeta) => number;
  chunkLen: (meta: SangFilmMeta, n: number) => number;
  readMeta: (cache: Cache) => Promise<SangFilmMeta | null>;
  writeMeta: (cache: Cache, meta: SangFilmMeta) => Promise<SangFilmMeta>;
  fromResponse: (res: Response, prev?: SangFilmMeta) => SangFilmMeta | null;
  adopt: (cache: Cache, meta: SangFilmMeta) => Promise<SangFilmMeta>;
  prime: (key: string, meta: SangFilmMeta) => Promise<SangFilmMeta>;
  putChunk: (cache: Cache, n: number, blob: Blob) => Promise<void>;
  list: () => Promise<Array<{ name: string; path: string; meta: SangFilmMeta | null }>>;
  count: (cache: Cache) => Promise<number>;
  keep: (key: string) => Promise<void>;
  isKept: (cache: Cache) => Promise<boolean>;
  tryLock: (name: string) => Promise<(() => void) | null>;
  watchdog: (ctl: AbortController) => { poke: () => void; stop: () => void };
  lockName: (key: string, n: number) => string;
}

declare global {
  interface Window {
    SangFilms?: SangFilmsGlobal;
  }
}

export interface SaveStatus {
  state: 'off' | 'saving' | 'paused' | 'buffered' | 'saved' | 'error';
  pct: number;
  mode: 'full' | 'buffer';
  /** Downloaded by hand: the cleanup leaves it. */
  kept?: boolean;
  aheadMin?: number;
  /** Which stretches of the film are on this device, as [from, to] percent of its length. */
  parts?: Array<[number, number]>;
  /** Why saving stopped, with state 'error': storage full, Drive refused (403), Drive limited (429) or another failure. */
  reason?: 'quota' | 'refused' | 'limited' | 'failed';
}

/** Runs of saved pieces as percent ranges of the film. */
export function savedParts(have: ReadonlySet<number>, total: number): Array<[number, number]> {
  if (!total) return [];
  const list = [...have].filter((n) => n >= 0 && n < total).sort((a, b) => a - b);
  const out: Array<[number, number]> = [];
  let from = -1;
  let prev = -2;
  for (const n of list) {
    if (n !== prev + 1) {
      if (from >= 0) out.push([(from / total) * 100, ((prev + 1) / total) * 100]);
      from = n;
    }
    prev = n;
  }
  if (from >= 0) out.push([(from / total) * 100, ((prev + 1) / total) * 100]);
  return out;
}

const SAVED_COLOR = 'rgba(52, 211, 153, 0.28)';
/** The seek bar's track painted with those stretches: the `--saved` layer in index.css. */
export function savedLayer(parts?: Array<[number, number]>): string | undefined {
  if (!parts?.length) return undefined;
  const stops = parts.map(([a, b]) => {
    const end = Math.max(b, a + 0.4);
    return `transparent ${a}%, ${SAVED_COLOR} ${a}%, ${SAVED_COLOR} ${end}%, transparent ${end}%`;
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

export interface SavedFilmEntry {
  name: string;
  path: string;
  title: string;
  size: number;
  pct: number;
  used: number;
  source: 'cache' | 'opfs';
  /** Downloaded by hand: the cleanup leaves it. */
  kept?: boolean;
  movie?: string;
  duration?: number;
  type?: string;
}

export function canSaveFilms(): boolean {
  return Boolean(
    window.caches &&
    window.isSecureContext &&
    window.SangFilms &&
    location.hostname !== 'localhost' &&
    location.hostname !== '127.0.0.1',
  );
}

export function filmKeyOf(src: string): string {
  const u = new URL(src, location.href);
  return u.origin === location.origin ? u.pathname : u.href;
}

export function isDriveUrl(src: string): boolean {
  try {
    return new URL(src, location.href).origin === 'https://www.googleapis.com';
  } catch {
    return false;
  }
}

// The Drive API key comes to the page only inside a room's Drive film address.
// Remember the last one this device saw, so a film can be downloaded from Home
// with the very same address (the saved copy is keyed by it) that a room uses.
const DRIVE_KEY_STORE = 'sang-drive-key';

export function rememberDriveSource(src: string): void {
  try {
    const u = new URL(src, location.href);
    const key = u.origin === 'https://www.googleapis.com' ? u.searchParams.get('key') : null;
    if (key && localStorage.getItem(DRIVE_KEY_STORE) !== key) localStorage.setItem(DRIVE_KEY_STORE, key);
  } catch { /* ignore */ }
}

/** A Drive film's address exactly as the servers build it (sources.js driveMedia), or null if no key is known yet. */
export async function driveFilmSrc(id: string): Promise<string | null> {
  let key: string | null = null;
  try { key = localStorage.getItem(DRIVE_KEY_STORE); } catch { /* ignore */ }
  if (!key && window.SangFilms && window.caches) {
    // Films saved before the key was remembered carry it in their cache name.
    for (const f of await window.SangFilms.list().catch(() => [])) {
      if (isDriveUrl(f.path)) {
        rememberDriveSource(f.path);
        key = new URL(f.path).searchParams.get('key');
        if (key) break;
      }
    }
  }
  return key ? `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key)}` : null;
}

/** Prime film metadata in Cache Storage BEFORE setting <video src> so sw.js serves & locks from chunk 0. */
export async function primeFilm(
  src: string,
  meta: { size?: number; etag?: string; type?: string },
): Promise<void> {
  const F = window.SangFilms;
  rememberDriveSource(src);
  if (!canSaveFilms() || !F || !meta.size || meta.size <= 0 || !meta.etag) return;
  try {
    await F.prime(filmKeyOf(src), {
      size: meta.size,
      etag: meta.etag,
      type: meta.type || 'video/mp4',
    });
  } catch { /* ignore */ }
}

/** Smart lookahead chunk count based on video bitrate, duration, & connection speed. */
export function computeSmartBufferChunks(
  fileSizeBytes: number,
  chunkSizeBytes: number,
  durationSec?: number,
  measuredBps?: number,
): { chunks: number; aheadMin: number } {
  const nav = navigator as Navigator & { connection?: { downlink?: number; saveData?: boolean } };
  const saveData = deviceSaveData();
  const downlinkMbps = nav.connection?.downlink || 10;

  const targetSec = saveData ? 150 : downlinkMbps >= 20 ? 300 : 240;

  let bytesPerSec = 1_400_000;
  if (durationSec && durationSec > 10 && fileSizeBytes > 0) {
    bytesPerSec = fileSizeBytes / durationSec;
  } else if (fileSizeBytes > 2_500_000_000) {
    bytesPerSec = 2_800_000;
  } else if (fileSizeBytes > 0 && fileSizeBytes < 120_000_000) {
    bytesPerSec = 500_000;
  }

  const slowBoost = measuredBps && measuredBps < bytesPerSec * 1.3 ? 1.35 : 1;
  const targetBytes = bytesPerSec * targetSec * slowBoost;
  const rawChunks = Math.ceil(targetBytes / Math.max(chunkSizeBytes, 262_144));
  const clamped = Math.max(12, Math.min(180, rawChunks));
  const actualMin = Math.max(1, Math.round((clamped * chunkSizeBytes) / Math.max(bytesPerSec, 100_000) / 60));
  return { chunks: clamped, aheadMin: actualMin };
}

/** List all saved/downloaded films (both Cache Storage chunks AND OPFS-prepared MKV->MP4 files). */
export async function listSavedFilms(): Promise<SavedFilmEntry[]> {
  const out: SavedFilmEntry[] = [];
  const F = window.SangFilms;
  if (F && window.caches) {
    const list = await F.list();
    for (const f of list) {
      if (!f.meta || !f.meta.size || f.meta.size <= 0) continue;
      const cache = await caches.open(f.name);
      const count = await F.count(cache);
      if (count <= 0) continue;
      const total = F.chunks(f.meta);
      const info = f.meta.info as { title?: string; movie?: string; duration?: number } | undefined;
      out.push({
        name: f.name,
        path: f.path,
        title: info?.title || decodeURIComponent(f.path.split('/').pop() || 'Saved film'),
        size: f.meta.size,
        pct: total ? Math.min(100, Math.round((count / total) * 100)) : 0,
        used: f.meta.used || 0,
        kept: await F.isKept(cache),
        source: 'cache',
        movie: info?.movie,
        duration: info?.duration || f.meta.duration,
        type: f.meta.type || 'video/mp4',
      });
    }
  }
  const opfsList = await listPreparedFilms().catch(() => []);
  for (const pf of opfsList) {
    out.push({
      name: `opfs:${pf.key}`,
      path: pf.key,
      title: pf.title,
      size: pf.size,
      pct: 100,
      used: pf.at,
      kept: pf.kept,
      source: 'opfs',
      movie: pf.key,
      type: 'video/mp4',
    });
  }
  return out.sort((a, b) => b.used - a.used);
}

/** Assemble a playable local Blob/File from a saved Cache Storage or OPFS film (works 100% offline / when Drive is down!). */
export async function readSavedFilmBlob(entry: SavedFilmEntry): Promise<Blob | null> {
  if (entry.source === 'opfs') {
    return getPreparedFilm(entry.path);
  }
  const F = window.SangFilms;
  if (!F || !window.caches) return null;
  const cache = await caches.open(entry.name);
  const meta = await F.readMeta(cache);
  if (!meta) return null;
  const total = F.chunks(meta);
  const parts: Blob[] = [];
  for (let i = 0; i < total; i++) {
    const res = await cache.match(F.chunkKey(i));
    if (!res) return null; // Incomplete download
    parts.push(await res.blob());
  }
  return new Blob(parts, { type: meta.type || 'video/mp4' });
}

/** Find a fully saved local copy matching the current media URL or version key (for Drive-down local/P2P fallback). */
export async function findSavedFilmForMedia(src?: string | null, version?: string | null): Promise<SavedFilmEntry | null> {
  const all = await listSavedFilms();
  if (version) {
    const opfsHit = all.find((x) => x.source === 'opfs' && x.path === version && x.pct >= 100);
    if (opfsHit) return opfsHit;
  }
  if (src) {
    const key = filmKeyOf(src);
    const cacheHit = all.find((x) => x.source === 'cache' && x.path === key && x.pct >= 100);
    if (cacheHit) return cacheHit;
  }
  return null;
}

export async function removeSavedFilm(entry: SavedFilmEntry): Promise<void> {
  if (entry.source === 'opfs') {
    await deletePreparedFilm(entry.path);
  } else if (window.caches) {
    await caches.delete(entry.name);
  }
}

const useLock = (key: string) => `sang:${key}:use`;

/** Mark a film as playing or being saved here, in this tab, until the returned function is called. The cleanup leaves it. */
export function holdFilm(key: string): () => void {
  let free: () => void = () => {};
  const done = new Promise<void>((r) => { free = r; });
  void navigator.locks?.request(useLock(key), { mode: 'shared' }, () => done).catch(() => {});
  return free;
}

/** A saved film played without a saver (the offline player): it counts as watched now, and stays while it's held. */
export function watchFilm(src: string): () => void {
  const key = filmKeyOf(src);
  const F = window.SangFilms;
  if (F && window.caches) {
    void caches.has(F.cacheName(key)).then(async (here) => {
      const cache = here && await caches.open(F.cacheName(key));
      const meta = cache && await F.readMeta(cache);
      if (cache && meta) await F.writeMeta(cache, { ...meta, used: Date.now() });
    }).catch(() => {});
  }
  return holdFilm(key);
}

/** Never delete this film in the cleanup. */
export async function keepFilm(entry: SavedFilmEntry): Promise<void> {
  if (entry.source === 'opfs') keepPreparedFilm(entry.path);
  else await window.SangFilms?.keep(entry.path);
}

/** Delete this film unless it's playing or being saved, in any tab, or `still` says no by then. */
export async function removeUnusedFilm(entry: SavedFilmEntry, still: (now: SavedFilmEntry) => boolean): Promise<boolean> {
  if (!navigator.locks) return false;
  return navigator.locks.request(useLock(entry.path), { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    const now = (await listSavedFilms()).find((x) => x.name === entry.name);
    if (!now || !still(now)) return false;
    await removeSavedFilm(now);
    return true;
  });
}

// Room the browser needs beside the film itself.
const SPARE = 100 * 1024 * 1024;

/** Whether this device has space for that much more. Where the browser can't say, it does. */
export async function hasRoomFor(bytes: number): Promise<boolean> {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  if (!est || !est.quota || est.usage == null) return true;
  return est.quota - est.usage >= bytes + SPARE;
}

export const DRIVE_AHEAD_CHUNKS = 200; // ~200 MB kept ready ahead of the playhead for Drive films

export function createFilmSaver(onChange: (st: SaveStatus | null) => void) {
  let abort: AbortController | null = null;
  let stopped = false;
  // Each start() gets its own number; a loop from an earlier start() sees it has
  // been replaced and ends, so two loops never fetch the same film side by side.
  let generation = 0;
  let activeKey: string | null = null;
  let nextChunk = 0;
  let knownDuration = 0;
  let forceFull = false;
  // Shared with the BroadcastChannel listener while a film is being saved.
  let haveRef: Set<number> | null = null;
  let totalRef = 0;
  let receivingRef = -1;
  let restartAt: number | null = null;
  let reportRef: (() => void) | null = null;
  // Paused by hand: nothing more is fetched until resume(), or another film.
  let paused = false;
  let wake: (() => void) | null = null;
  let release: (() => void) | null = null;
  let kept = false;

  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('sang-films') : null;
  if (channel) {
    channel.onmessage = (e) => {
      const m = e.data as { key?: string; reading?: number; stored?: number } | null;
      if (!m || !activeKey || m.key !== activeKey) return;
      if (Number.isInteger(m.stored) && haveRef) {
        haveRef.add(m.stored!);
        reportRef?.();
      }
      if (Number.isInteger(m.reading)) {
        const n = m.reading!;
        // A peek at the file's tail (where some MP4s keep their index) isn't a seek.
        if (totalRef && n >= totalRef - 3) return;
        nextChunk = Math.max(0, n);
        // The player jumped somewhere this saver isn't covering: stop the current
        // request and carry on just after where the player is reading (the service
        // worker fetches the piece the player needs right now itself).
        if (haveRef && !haveRef.has(n) && receivingRef >= 0 && (n < receivingRef || n > receivingRef + 2)) {
          restartAt = n + 1;
          abort?.abort();
        }
      }
    };
  }

  function stop() {
    stopped = true;
    forceFull = false;
    paused = false;
    wake?.();
    abort?.abort();
    abort = null;
    activeKey = null;
    haveRef = null;
    totalRef = 0;
    receivingRef = -1;
    restartAt = null;
    reportRef = null;
    release?.();
    release = null;
    kept = false;
    onChange(null);
  }

  async function start(
    src: string,
    info?: { title?: string; movie?: string; duration?: number },
    opts?: { forceFull?: boolean; size?: number; etag?: string; type?: string },
  ) {
    stop();
    const myGen = ++generation;
    const live = () => !stopped && generation === myGen;
    const F = window.SangFilms;
    const isDrive = isDriveUrl(src);
    if (isDrive) rememberDriveSource(src);
    forceFull = Boolean(opts?.forceFull);
    // The whole film, always, unless it doesn't fit here: then a few minutes
    // ahead (a Drive film's in one long request instead of many small ones).
    // Data Saver and a slow line don't change that: the film is saved ahead of
    // the player, so the player never waits on the line.
    let fits = true;
    const modeNow = (): 'full' | 'buffer' => (forceFull || fits ? 'full' : 'buffer');
    const mode = modeNow();
    if (!canSaveFilms() || !F) {
      onChange({ state: 'off', pct: 0, mode });
      return;
    }
    stopped = false;
    knownDuration = info?.duration || 0;
    const key = filmKeyOf(src);
    activeKey = key;
    release = holdFilm(key);

    try {
      const cache = await caches.open(F.cacheName(key));
      let meta = await F.readMeta(cache);
      if (opts?.size && opts.size > 0 && opts.etag) {
        meta = await F.adopt(cache, { size: opts.size, etag: opts.etag, type: opts.type || 'video/mp4' });
      }
      if (!meta) {
        // Drive answers carry no ETag, so without primed metadata there is nothing safe to save.
        if (isDrive) { onChange({ state: 'off', pct: 0, mode }); return; }
        const head = await fetch(key, { method: 'HEAD', cache: 'no-store' });
        const got = F.fromResponse(head);
        if (!got) { onChange({ state: 'off', pct: 0, mode }); return; }
        meta = await F.adopt(cache, got);
      }
      meta = await F.writeMeta(cache, {
        ...meta,
        used: Date.now(),
        ...(knownDuration ? { duration: knownDuration } : {}),
        ...(info ? { info } : {}),
      });
      if (forceFull) await F.keep(key);
      kept = await F.isKept(cache);
      const total = F.chunks(meta);
      const have = new Set<number>();
      for (const req of await cache.keys()) {
        const m = /\/__sang\/c\/(\d+)$/.exec(new URL(req.url).pathname);
        if (m) have.add(Number(m[1]));
      }
      haveRef = have;
      totalRef = total;
      let measuredBps = 0;
      let slowDowns = 0;

      const aheadFor = (m: 'full' | 'buffer') => {
        if (m === 'full') return total;
        if (isDrive) return DRIVE_AHEAD_CHUNKS;
        return computeSmartBufferChunks(meta!.size, F.CHUNK, knownDuration || meta!.duration, measuredBps).chunks;
      };
      const aheadMin = () => computeSmartBufferChunks(meta!.size, F.CHUNK, knownDuration || meta!.duration, measuredBps).aheadMin;

      const report = (state: SaveStatus['state'], reason?: SaveStatus['reason']) => {
        if (live() && activeKey === key) {
          onChange({ state, pct: total ? Math.round((have.size / total) * 100) : 0, mode: modeNow(), aheadMin: aheadMin(), kept, parts: savedParts(have, total), ...(reason ? { reason } : {}) });
        }
      };
      reportRef = () => report(have.size >= total ? 'saved' : paused ? 'paused' : 'saving');

      // First missing piece we can take (another fetcher may hold a piece's lock).
      const claimNext = async (from: number, limit: number, wrap: boolean): Promise<{ n: number; release: () => void } | null | 'busy'> => {
        let sawBusy = false;
        const scan = async (a: number, b: number) => {
          for (let i = a; i < b; i++) {
            if (have.has(i)) continue;
            const release = await F.tryLock(F.lockName(key, i));
            if (!release) { sawBusy = true; continue; }
            if (await cache.match(F.chunkKey(i))) { have.add(i); release(); continue; }
            return { n: i, release };
          }
          return null;
        };
        const hit = (await scan(Math.min(from, total), limit)) || (wrap ? await scan(0, Math.min(from, total)) : null);
        if (hit) return hit;
        return sawBusy ? 'busy' : null;
      };

      while (live() && activeKey === key) {
        if (paused) {
          report('paused');
          await new Promise<void>((r) => { wake = r; });
          wake = null;
          continue;
        }
        fits = await hasRoomFor(meta.size - have.size * F.CHUNK);
        if (!live()) return;
        const m = modeNow();
        const from = restartAt ?? nextChunk;
        restartAt = null;
        const limit = Math.min(total, from + aheadFor(m));
        const claimed = await claimNext(from, limit, m === 'full');
        if (claimed === 'busy') { await new Promise((r) => setTimeout(r, 500)); continue; }
        if (!claimed) {
          report(have.size >= total ? 'saved' : 'buffered');
          if (m === 'full' && have.size >= total) return;
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }

        let { n, release } = claimed as { n: number; release: () => void };
        let current: (() => void) | null = release;
        let savedAny = false;
        const ctl = new AbortController();
        abort = ctl;
        // Paused while the piece was being claimed.
        if (paused) { release(); abort = null; continue; }
        receivingRef = n;
        report('saving');
        // A connection gone silent sends no error. Without this it would hold the piece
        // for good, and the player, which waits for that piece, would stop with it.
        const dog = F.watchdog(ctl);
        try {
          const t0 = performance.now();
          let bytesRead = 0;
          const res = await fetch(key, { headers: { Range: `bytes=${n * F.CHUNK}-` }, signal: ctl.signal, cache: 'no-store' });
          dog.poke();
          if (res.status === 403) {
            // Google refuses this network or file: asking again only makes it worse.
            report('error', 'refused');
            return;
          }
          if (res.status === 429) {
            res.body?.cancel().catch(() => {});
            dog.stop();
            if (++slowDowns > 1) { report('error', 'limited'); return; }
            report('error', 'limited');
            current?.();
            current = null;
            await new Promise((r) => setTimeout(r, 60_000));
            continue;
          }
          if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
          if (!res.body) throw new Error('No response body');
          const reader = res.body.getReader();
          let parts: Uint8Array[] = [];
          let got = 0;
          for (;;) {
            if (!live() || activeKey !== key) { ctl.abort(); break; }
            const { done, value } = await reader.read();
            if (done) break;
            if (!value?.byteLength) continue;
            dog.poke();
            bytesRead += value.byteLength;
            measuredBps = bytesRead / Math.max(0.05, (performance.now() - t0) / 1000);
            let v = value;
            let finished = false;
            while (v.byteLength && n < total) {
              const want = F.chunkLen(meta, n) - got;
              const take = v.subarray(0, want);
              parts.push(take);
              got += take.byteLength;
              v = v.subarray(take.byteLength);
              if (got < F.chunkLen(meta, n)) continue;
              await F.putChunk(cache, n, new Blob(parts as BlobPart[]));
              have.add(n);
              savedAny = true;
              current?.();
              current = null;
              parts = [];
              got = 0;
              report('saving');
              n++;
              receivingRef = n;
              const lim = Math.min(total, nextChunk + aheadFor(modeNow()) + 1);
              if (n >= total || n >= lim || have.has(n)) { finished = true; break; }
              current = await F.tryLock(F.lockName(key, n));
              if (!current) { finished = true; break; }
            }
            if (finished) { ctl.abort(); break; }
          }
        } catch (err) {
          if (!live()) return;
          // Storage is full: retrying every few seconds can't help, so stop saving.
          if ((err as Error)?.name === 'QuotaExceededError') { report('error', 'quota'); return; }
          if ((err as Error)?.name !== 'AbortError' && !savedAny) {
            report('error', 'failed');
            await new Promise((r) => setTimeout(r, 5000));
          }
        } finally {
          dog.stop();
          current?.();
          receivingRef = -1;
          if (abort === ctl) abort = null;
        }
      }
    } catch (err) {
      if (live()) onChange({ state: 'error', pct: 0, mode, reason: (err as Error)?.name === 'QuotaExceededError' ? 'quota' : 'failed' });
    }
  }

  return {
    start,
    stop,
    pause() {
      if (stopped || !activeKey) return;
      paused = true;
      abort?.abort();
    },
    resume() {
      paused = false;
      wake?.();
    },
    /** Leave the film playing out of the cleanup. */
    async keep() {
      if (!activeKey) return;
      await window.SangFilms?.keep(activeKey);
      kept = true;
      reportRef?.();
    },
    setDuration(sec: number) {
      if (Number.isFinite(sec) && sec > 0) knownDuration = sec;
    },
    setProgress(fraction: number, totalBytes?: number) {
      const F = window.SangFilms;
      if (!F || !Number.isFinite(fraction) || !totalBytes) return;
      nextChunk = Math.max(0, Math.floor((fraction * totalBytes) / F.CHUNK));
    },
  };
}
