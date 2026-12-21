// Chunked background film saver using SangFilms (filmstore.js) + Cache Storage + OPFS.
// - Google Drive videos ALWAYS enforce full single-stream download (1 HTTP request instead of
//   repeated range bursts that trip Drive rate limits) and share Web Locks + BroadcastChannel
//   with sw.js so player and saver never download the same bytes twice.
// - Any saved/downloaded film (Cache Storage OR OPFS-prepared MKV->MP4) can be read directly
//   as a local Blob so you can play or P2P-stream it to a room even when Google Drive is down!
import { deviceSaveData, effectiveDataMode } from './prefs';
import { deletePreparedFilm, getPreparedFilm, listPreparedFilms } from './prepare';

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
  tryLock: (name: string) => Promise<(() => void) | null>;
  lockName: (key: string, n: number) => string;
}

declare global {
  interface Window {
    SangFilms?: SangFilmsGlobal;
  }
}

export interface SaveStatus {
  state: 'off' | 'saving' | 'buffered' | 'saved' | 'error';
  pct: number;
  mode: 'full' | 'buffer' | 'stream';
  aheadMin?: number;
}

export interface SavedFilmEntry {
  name: string;
  path: string;
  title: string;
  size: number;
  pct: number;
  used: number;
  source: 'cache' | 'opfs';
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

/** Prime film metadata in Cache Storage BEFORE setting <video src> so sw.js serves & locks from chunk 0. */
export async function primeFilm(
  src: string,
  meta: { size?: number; etag?: string; type?: string },
): Promise<void> {
  const F = window.SangFilms;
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

/** Delete downloaded films not played within the last `maxAgeDays` days. Returns deleted count. */
export async function cleanupOldDownloads(maxAgeDays = 7): Promise<number> {
  if (!window.caches) return 0;
  const list = await listSavedFilms();
  const cutoff = Date.now() - maxAgeDays * 86_400_000;
  let removed = 0;
  for (const it of list) {
    if (it.used > 0 && it.used < cutoff) {
      await removeSavedFilm(it);
      removed++;
    }
  }
  return removed;
}

export function createFilmSaver(onChange: (st: SaveStatus | null) => void) {
  let abort: AbortController | null = null;
  let stopped = false;
  let activeKey: string | null = null;
  let nextChunk = 0;
  let knownDuration = 0;
  let forceFull = false;
  let haveRef: Set<number> | null = null;
  let reportRef: (() => void) | null = null;

  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('sang-films') : null;
  if (channel) {
    channel.onmessage = (e) => {
      const m = e.data as { key?: string; reading?: number; stored?: number } | null;
      if (!m || !activeKey || m.key !== activeKey) return;
      if (Number.isInteger(m.reading)) {
        nextChunk = Math.max(0, m.reading!);
      }
      if (Number.isInteger(m.stored) && haveRef) {
        haveRef.add(m.stored!);
        reportRef?.();
      }
    };
  }

  function stop() {
    stopped = true;
    forceFull = false;
    abort?.abort();
    abort = null;
    activeKey = null;
    haveRef = null;
    reportRef = null;
    onChange(null);
  }

  async function start(
    src: string,
    info?: { title?: string; movie?: string; duration?: number },
    opts?: { forceFull?: boolean; size?: number; etag?: string; type?: string },
  ) {
    stop();
    const F = window.SangFilms;
    const isDrive = isDriveUrl(src);
    // Google Drive struggles with repeated streaming range requests — ALWAYS enforce full single-stream download!
    forceFull = Boolean(opts?.forceFull) || isDrive;
    const mode = forceFull ? 'full' : effectiveDataMode();
    if (!canSaveFilms() || !F || mode === 'stream') {
      onChange({ state: 'off', pct: 0, mode });
      return;
    }
    stopped = false;
    knownDuration = info?.duration || 0;
    const key = filmKeyOf(src);
    activeKey = key;

    try {
      const cache = await caches.open(F.cacheName(key));
      let meta = await F.readMeta(cache);
      if (opts?.size && opts.size > 0 && opts.etag) {
        meta = await F.adopt(cache, {
          size: opts.size,
          etag: opts.etag,
          type: opts.type || 'video/mp4',
        });
      }
      if (!meta) {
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
      const total = F.chunks(meta);
      const have = new Set<number>();
      for (const req of await cache.keys()) {
        const m = /\/__sang\/c\/(\d+)$/.exec(new URL(req.url).pathname);
        if (m) have.add(Number(m[1]));
      }
      haveRef = have;
      let measuredBps = 0;
      let rateLimitHits = 0;

      const currentMode = (): 'full' | 'buffer' | 'stream' => (forceFull || isDrive ? 'full' : effectiveDataMode());

      const report = (state: SaveStatus['state'], aheadMin?: number) => {
        if (!stopped && activeKey === key) {
          onChange({
            state,
            pct: total ? Math.round((have.size / total) * 100) : 0,
            mode: currentMode(),
            aheadMin,
          });
        }
      };
      reportRef = () => report(have.size >= total ? 'saved' : 'saving');

      const findFirstMissing = (limit: number, mNow: 'full' | 'buffer' | 'stream'): number => {
        for (let i = Math.min(nextChunk, total); i < limit; i++) {
          if (!have.has(i)) return i;
        }
        if (mNow === 'full') {
          for (let i = 0; i < Math.min(nextChunk, total); i++) {
            if (!have.has(i)) return i;
          }
        }
        return -1;
      };

      // Single continuous streaming request from the first missing piece (1 HTTP call total!).
      while (!stopped && activeKey === key) {
        const mNow = currentMode();
        if (mNow === 'stream') {
          report('off');
          return;
        }
        const smart = computeSmartBufferChunks(meta.size, F.CHUNK, knownDuration || meta.duration, measuredBps);
        const limit = mNow === 'buffer' ? Math.min(total, nextChunk + smart.chunks) : total;
        let n = findFirstMissing(limit, mNow);

        if (n === -1) {
          report(mNow === 'buffer' && have.size < total ? 'buffered' : 'saved', smart.aheadMin);
          if (mNow === 'full') return;
          await new Promise((r) => setTimeout(r, 3500));
          continue;
        }
        report('saving', smart.aheadMin);
        let release = await F.tryLock(F.lockName(key, n));
        if (!release) { await new Promise((r) => setTimeout(r, 400)); continue; }
        // Re-check after acquiring lock in case sw.js just stored piece n!
        if (await cache.match(F.chunkKey(n))) {
          have.add(n);
          release();
          report('saving', smart.aheadMin);
          continue;
        }
        let hitRateLimit = false;
        let savedAny = false;
        const ctl = new AbortController();
        abort = ctl;
        try {
          const startByte = n * F.CHUNK;
          const t0 = performance.now();
          let bytesRead = 0;
          const res = await fetch(key, {
            headers: { Range: `bytes=${startByte}-` },
            signal: ctl.signal,
            cache: 'no-store',
          });
          if (res.status === 403 || res.status === 429) {
            hitRateLimit = true;
            rateLimitHits++;
            throw new Error(`HTTP ${res.status}`);
          }
          if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
          if (!res.body) throw new Error('No response body');
          rateLimitHits = 0;
          const reader = res.body.getReader();
          let parts: Uint8Array[] = [];
          let chunkHave = 0;

          while (!stopped && activeKey === key) {
            const { done, value } = await reader.read();
            if (done) {
              if (chunkHave > 0 && n < total && chunkHave === F.chunkLen(meta, n)) {
                await F.putChunk(cache, n, new Blob(parts as BlobPart[]));
                have.add(n);
                savedAny = true;
              }
              break;
            }
            if (!value || !value.byteLength) continue;
            bytesRead += value.byteLength;
            const elapsedSec = Math.max(0.05, (performance.now() - t0) / 1000);
            measuredBps = bytesRead / elapsedSec;

            let v = value;
            while (v.byteLength && n < total) {
              const need = F.chunkLen(meta, n) - chunkHave;
              const take = v.subarray(0, need);
              parts.push(take);
              chunkHave += take.byteLength;
              v = v.subarray(take.byteLength);
              if (chunkHave < F.chunkLen(meta, n)) continue;

              await F.putChunk(cache, n, new Blob(parts as BlobPart[]));
              have.add(n);
              savedAny = true;
              release?.();
              release = null;
              parts = [];
              chunkHave = 0;

              const modeNow = currentMode();
              const smartNow = computeSmartBufferChunks(meta.size, F.CHUNK, knownDuration || meta.duration, measuredBps);
              report('saving', smartNow.aheadMin);

              n++;
              const limNow = modeNow === 'buffer' ? Math.min(total, nextChunk + smartNow.chunks) : total;
              if (stopped || modeNow === 'stream' || n >= limNow || have.has(n)) {
                ctl.abort();
                break;
              }
              release = await F.tryLock(F.lockName(key, n));
              if (!release) {
                ctl.abort();
                break;
              }
            }
          }
        } catch (err) {
          if (stopped) return;
          if ((err as Error)?.name !== 'AbortError' && !savedAny) {
            report('error');
            if (hitRateLimit && rateLimitHits >= 2) {
              return;
            }
            const waitMs = hitRateLimit ? 30_000 * rateLimitHits : 3000;
            await new Promise((r) => setTimeout(r, waitMs));
          }
        } finally {
          release?.();
          if (abort === ctl) abort = null;
        }
      }
    } catch {
      if (!stopped) onChange({ state: 'error', pct: 0, mode });
    }
  }

  return {
    start,
    stop,
    promoteFull() {
      forceFull = true;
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
