// Saves the film that's playing onto this device in the background, so that
// a slow or patchy connection to the host stops mattering once it's saved.
//
// It fetches the film in one long request from the first piece it lacks,
// keeping each 1 MiB piece as it completes (filmstore.js). The pieces just
// ahead of where the player is reading come first: the service worker says
// where that is, and after a seek the saver starts over from there. If the
// connection drops it waits and goes on from the first missing piece, so at
// most the one unfinished piece is fetched again. Saved pieces outlast a
// reload, so reopening the film carries on where the saving stopped.
//
// Saved films stay until the viewer deletes them (saved.js lists them), or
// until a new film needs the room: then the oldest-watched go first, films
// only partly saved before whole ones.
//
// The player itself never switches source: the service worker serves every
// piece it has from the device, so when the last one is saved, playback is
// already entirely local.
import './filmstore.js';
import { effectiveDataMode } from './prefs.js';

const F = self.SangFilms;
const SPARE = 500 * 1024 * 1024;       // room to leave free on the device
const BUFFER_AHEAD_CHUNKS = 20;        // ~20 MiB ahead in 'buffer' / Data Saver mode

export const prime = (src, info) => F.prime(keyOf(src), info);
const keyOf = (src) => {
  const u = new URL(src, location.href);
  return u.origin === location.origin ? u.pathname : u.href;
};

export const canSave = () => Boolean(self.caches && window.isSecureContext && location.hostname !== 'localhost');

export function createSaver(onChange) {
  let job = null;
  const channel = 'BroadcastChannel' in self ? new BroadcastChannel('sang-films') : null;
  if (channel) {
    channel.onmessage = (e) => {
      const m = e.data;
      if (!job || m?.key !== job.key) return;
      if (Number.isInteger(m.reading)) job.reading(m.reading);
      if (Number.isInteger(m.stored)) job.stored(m.stored);
    };
  }
  addEventListener('online', () => job?.wake());
  return {
    // `info`: what playing it later without the server takes (see saved.js).
    start(src, info = null) {
      const mode = effectiveDataMode();
      if (mode === 'stream') {
        job?.stop();
        job = null;
        onChange({ state: 'off', pct: 0, mode });
        return;
      }
      const k = keyOf(src);
      if (job?.key === k && job.mode === mode) return;
      job?.stop();
      job = new Job(k, onChange, info, mode);
    },
    stop() {
      job?.stop();
      job = null;
      onChange(null);
    },
    // Where the player is, as a fraction of the film, for when no service
    // worker reports it (the first visit, before it takes over).
    at(fraction) {
      if (job?.meta && Number.isFinite(fraction)) job.reading(Math.floor(fraction * F.chunks(job.meta)));
    },
    get status() { return job?.status || null; },
    get key() { return job?.key || null; },
  };
}

class Job {
  constructor(key, onChange, info, mode = 'full') {
    this.key = key;
    this.info = info;
    this.mode = mode;
    this.onChange = onChange;
    this.have = new Set();
    this.busy = new Map();             // piece → when another fetcher had it
    this.next = 0;                     // first piece the player will want
    this.stopped = false;
    this.abort = null;                 // stops the current request
    this.wakeUp = null;
    this.status = { state: 'starting', pct: 0 };
    this.run().catch((err) => {
      if (!this.stopped) this.set('error', String(err?.message || err));
    });
  }

  stop() {
    this.stopped = true;
    this.abort?.abort();
    this.wake();
  }

  wake() { this.wakeUp?.(); }

  set(state, extra = {}) {
    if (this.stopped) return;
    const total = this.meta ? F.chunks(this.meta) : 0;
    this.status = { state, pct: total ? (this.have.size / total) * 100 : 0, size: this.meta?.size || 0, ...extra };
    this.onChange(this.status);
  }

  // The player reads piece n. If this saver is already fetching it, the
  // player waits for it rather than fetching it a second time.
  reading(n) {
    if (this.meta && n >= F.chunks(this.meta) - 2 && n > 0) return;   // a look at the file's tail
    this.next = n;
    this.wake();
    if (this.receiving !== undefined && this.firstMissing() !== this.receiving) this.abort?.abort();
  }

  stored(n) {
    this.have.add(n);
    if (this.status.state === 'saving') this.set('saving');
  }

  firstMissing() {
    const total = F.chunks(this.meta);
    const now = Date.now();
    const free = (i) => !this.have.has(i) && !(this.busy.get(i) > now - 5000);
    const start = Math.min(this.next, total);
    const limit = this.mode === 'buffer' ? Math.min(total, start + BUFFER_AHEAD_CHUNKS) : total;
    for (let i = start; i < limit; i++) if (free(i)) return i;
    if (this.mode === 'buffer') return -2;   // buffer window full: wait until playhead advances
    for (let i = 0; i < start; i++) if (free(i)) return i;
    for (let i = 0; i < total; i++) if (!this.have.has(i)) return i;   // only busy ones left
    return -1;
  }

  nap(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      this.wakeUp = () => { clearTimeout(t); resolve(); };
    });
  }

  async run() {
    this.cache = await caches.open(F.cacheName(this.key));
    for (let i = 0; !this.meta; i++) {
      this.meta = await F.readMeta(this.cache);
      if (this.meta) break;
      try {
        const got = F.fromResponse(await fetch(this.key, { method: 'HEAD', cache: 'no-store' }));
        if (!got) return this.set('off');
        this.meta = await F.adopt(this.cache, got);
      } catch {
        this.set('waiting');
        await this.nap(Math.min(1000 * 2 ** i, 15000));
        if (this.stopped) return;
      }
    }
    for (const req of await this.cache.keys()) {
      const m = /\/__sang\/c\/(\d+)$/.exec(new URL(req.url).pathname);
      if (m) this.have.add(Number(m[1]));
    }
    this.meta = await F.writeMeta(this.cache, { ...this.meta, used: Date.now(), ...(this.info ? { info: this.info } : {}) });
    if (this.have.size < F.chunks(this.meta) && !(await this.makeRoom())) return this.set('nospace');
    navigator.storage?.persist?.().catch(() => {});
    await this.saveSubtitles();

    for (let fails = 0; !this.stopped;) {
      const start = this.firstMissing();
      if (start === -1) return this.set('saved');
      if (start === -2) {
        this.set('buffered');
        await this.nap(15_000);
        continue;
      }
      this.set('saving');
      try {
        if (await this.pull(start)) fails = 0;
      } catch (err) {
        if (this.stopped) return;
        if (err?.name === 'QuotaExceededError') return this.set('nospace');
        if (err?.changed) { this.have.clear(); fails = 0; continue; }
        if (err?.name === 'AbortError') continue;          // a seek: start again from there
        fails++;
        this.set('waiting');
        await this.nap(Math.min(1000 * 2 ** fails, 5000));
      }
    }
  }

  // Subtitle files go in with the film, so they show offline too (the
  // service worker finds them there when the server can't be reached).
  async saveSubtitles() {
    const media = this.info?.media;
    const srcs = new Set([...(media?.subtitleTracks || []).map((t) => t.src), media?.subtitles].filter(Boolean));
    for (const src of srcs) {
      try {
        const url = new URL(src, location.href).href;
        if (await this.cache.match(url)) continue;
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok) await this.cache.put(url, res);
      } catch { /* offline: next time */ }
    }
  }

  // Make room for the rest of this film if the device is short of it: the
  // films watched longest ago go, partly saved ones first. A film is never
  // dropped just for being old.
  async makeRoom() {
    const need = this.meta.size - this.have.size * F.CHUNK + SPARE;
    const roomy = async () => {
      if (!navigator.storage?.estimate) return true;
      const { quota, usage } = await navigator.storage.estimate();
      return quota - usage >= need;
    };
    if (await roomy()) return true;
    const others = [];
    for (const f of await F.list()) {
      if (f.path === this.key) continue;
      const whole = f.meta ? (await F.count(await caches.open(f.name))) >= F.chunks(f.meta) : false;
      others.push({ ...f, whole });
    }
    others.sort((a, b) => a.whole - b.whole || (a.meta?.used || 0) - (b.meta?.used || 0));
    for (const f of others) {
      await caches.delete(f.name);
      if (await roomy()) return true;
    }
    return false;
  }

  // Take piece n unless the player's fetch has it or it's already saved.
  async claim(n) {
    if (this.have.has(n)) return null;
    const release = await F.tryLock(F.lockName(this.key, n));
    if (!release) { this.busy.set(n, Date.now()); return null; }
    if (await this.cache.match(F.chunkKey(n))) {
      release();
      this.have.add(n);
      return null;
    }
    return release;
  }

  // One request from piece `start` on, saving pieces as they complete, until
  // the end, a gap closes, or the player needs somewhere else first. True if
  // it saved anything.
  async pull(start) {
    const meta = this.meta;
    const total = F.chunks(meta);
    let n = start;
    let release = await this.claim(n);
    if (!release) return false;
    const ctl = new AbortController();
    this.abort = ctl;
    const dog = F.watchdog(ctl);       // a silent connection: give up and go again
    let saved = false;
    try {
      const res = await fetch(this.key, { headers: { Range: `bytes=${n * F.CHUNK}-` }, signal: ctl.signal, cache: 'no-store' });
      dog.poke();
      if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
      const got = F.fromResponse(res, meta);
      if (!got || got.etag !== meta.etag) {
        ctl.abort();
        if (got) this.meta = await F.adopt(this.cache, got);
        throw Object.assign(new Error('changed'), { changed: true });
      }
      const reader = res.body.getReader();
      let parts = [];
      let have = 0;
      this.receiving = n;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) throw new Error('The connection closed early');
        dog.poke();
        let v = value;
        while (v.byteLength) {
          const want = F.chunkLen(meta, n) - have;
          const take = v.subarray(0, want);
          parts.push(take);
          have += take.byteLength;
          v = v.subarray(take.byteLength);
          if (have < F.chunkLen(meta, n)) continue;
          await F.putChunk(this.cache, n, new Blob(parts));
          this.have.add(n);
          saved = true;
          release();
          release = null;
          parts = [];
          have = 0;
          this.set('saving');
          n++;
          if (n >= total || this.firstMissing() !== n || !(release = await this.claim(n))) {
            ctl.abort();
            return true;
          }
          this.receiving = n;
        }
      }
    } catch (err) {
      if (saved && err?.name === 'AbortError') return true;
      throw err;
    } finally {
      dog.stop();
      this.receiving = undefined;
      release?.();
      if (this.abort === ctl) this.abort = null;
    }
  }
}
