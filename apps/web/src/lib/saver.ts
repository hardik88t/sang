// Chunked background film saver using SangFilms (filmstore.js) + Cache Storage.
// Respects Prefs.dataMode: 'auto' (follows device Data Saver), 'full', 'buffer' (20 MiB ahead), 'stream' (off).
import { effectiveDataMode } from './prefs';

interface SangFilmMeta {
  size: number;
  type: string;
  etag: string;
  used?: number;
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
}

const BUFFER_CHUNKS = 20;

export function canSaveFilms(): boolean {
  return Boolean(window.caches && window.isSecureContext && window.SangFilms && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1');
}

export function createFilmSaver(onChange: (st: SaveStatus | null) => void) {
  let abort: AbortController | null = null;
  let stopped = false;
  let activeKey: string | null = null;
  let nextChunk = 0;

  function stop() {
    stopped = true;
    abort?.abort();
    abort = null;
    activeKey = null;
    onChange(null);
  }

  async function start(src: string, info?: unknown) {
    stop();
    const F = window.SangFilms;
    const mode = effectiveDataMode();
    if (!canSaveFilms() || !F || mode === 'stream') {
      onChange({ state: 'off', pct: 0, mode });
      return;
    }
    stopped = false;
    const u = new URL(src, location.href);
    const key = u.origin === location.origin ? u.pathname : u.href;
    activeKey = key;

    try {
      const cache = await caches.open(F.cacheName(key));
      let meta = await F.readMeta(cache);
      if (!meta) {
        const head = await fetch(key, { method: 'HEAD', cache: 'no-store' });
        const got = F.fromResponse(head);
        if (!got) { onChange({ state: 'off', pct: 0, mode }); return; }
        meta = await F.adopt(cache, got);
      }
      meta = await F.writeMeta(cache, { ...meta, used: Date.now(), ...(info ? { info } : {}) });
      const total = F.chunks(meta);
      const have = new Set<number>();
      for (const req of await cache.keys()) {
        const m = /\/__sang\/c\/(\d+)$/.exec(new URL(req.url).pathname);
        if (m) have.add(Number(m[1]));
      }
      const report = (state: SaveStatus['state']) => {
        if (!stopped && activeKey === key) {
          onChange({ state, pct: total ? Math.round((have.size / total) * 100) : 0, mode });
        }
      };

      while (!stopped && activeKey === key) {
        const limit = mode === 'buffer' ? Math.min(total, nextChunk + BUFFER_CHUNKS) : total;
        let pick = -1;
        for (let i = Math.min(nextChunk, total); i < limit; i++) {
          if (!have.has(i)) { pick = i; break; }
        }
        if (pick === -1 && mode === 'full') {
          for (let i = 0; i < Math.min(nextChunk, total); i++) {
            if (!have.has(i)) { pick = i; break; }
          }
        }
        if (pick === -1) {
          report(mode === 'buffer' && have.size < total ? 'buffered' : 'saved');
          if (mode === 'full') return;
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        report('saving');
        const release = await F.tryLock(F.lockName(key, pick));
        if (!release) { await new Promise((r) => setTimeout(r, 500)); continue; }
        try {
          const ctl = new AbortController();
          abort = ctl;
          const startByte = pick * F.CHUNK;
          const endByte = startByte + F.chunkLen(meta, pick) - 1;
          const res = await fetch(key, {
            headers: { Range: `bytes=${startByte}-${endByte}` },
            signal: ctl.signal,
            cache: 'no-store',
          });
          if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          await F.putChunk(cache, pick, blob);
          have.add(pick);
          report('saving');
        } catch (err) {
          if (stopped) return;
          if ((err as Error)?.name !== 'AbortError') {
            report('error');
            await new Promise((r) => setTimeout(r, 3000));
          }
        } finally {
          release();
        }
      }
    } catch {
      if (!stopped) onChange({ state: 'error', pct: 0, mode });
    }
  }

  return {
    start,
    stop,
    setProgress(fraction: number, totalBytes?: number) {
      const F = window.SangFilms;
      if (!F || !Number.isFinite(fraction) || !totalBytes) return;
      nextChunk = Math.max(0, Math.floor((fraction * totalBytes) / F.CHUNK));
    },
  };
}
