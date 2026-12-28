// Makes one copy of a film (./copies.js says when, and for how long). Each copy
// has a Copier of its own, a Durable Object that works from its alarm in turns of
// a few minutes, so a long film carries on after a restart:
//
//   hold     before there's a copy at all: the link is open, and the film plays
//            from it for people. A server would hang up on a connection nobody
//            reads, so a little is read now and then, and it's held for a few
//            minutes at most. After that a copy opens the link again.
//   pull     the link's bytes, in one long request, go into the bucket in parts.
//            If the connection drops it asks for the rest.
//   convert  anything but an MP4 or WebM, or a film a device couldn't play, goes
//            through a container with ffmpeg (../converter): the picture as it is,
//            every audio track, in one MP4. The MKV goes once that's made.
//
// A stream in pieces (HLS, .m3u8) has no file to pull: the container reads the
// pieces from their site and makes the MP4 straight away.
//
//   shrink   only when the admin asks, from the storage page: a finished copy's
//            picture and sound are made again, at a lower height or to fit in so many GB. The film plays
//            from its old file until the new one is whole, and then that one goes.
//            Or the big one stays, and the small one is a copy of its own.
//
// If the link stops working partway, what came is made into an MP4 of its own.
// Under ten minutes of film, everything is cleared. Otherwise it stays, people
// can watch that much, and a new link to the same file carries on from there.
import { DRIVE_API, parseZipEntry } from '../../sources.js';
import { folderOf, goesAt, IN_USE_MS, copyById, copier, makeSpace, askForCopy, CopyError } from './copies.js';
import { keepWatched } from './libraries.js';
import { openEntry, refOf, sorted, titleOf, zipLimit, ZipError } from './zips.js';
import { factsOf, moovAfter, PLAIN, PRINT_BYTES, printOf, sizeFrom, sniff, TYPE_OF } from './film-file.js';

const MB = 1024 * 1024;
export const PART = 8 * MB;             // R2 wants every part but the last the same size, 5 MB or more
const AT_ONCE = 3;
const TURN_MS = 8 * 60_000;             // an alarm may run for 15 minutes
const TELL_MS = 2_000;
const SHRINK_TELL_MS = 5_000;
const STALL_MS = 45_000;
const WAITS = [2, 5, 15, 30, 60];       // seconds before each new try
const MAX_TAIL = 64 * MB;
export const WORTH_KEEPING = 10 * 60;   // seconds of film
const HOLD_MS = 4 * 60_000;
const SIP = 256 * 1024;                 // read this much,
const SIP_MS = 15_000;                  // this often, while a link is only held
// It's paid for by the second, and one processor is done in a quarter of the time of the small sizes.
const CONVERTER = { vcpu: 1, memoryMib: 3072, diskMb: 4000 };
// Making the picture again takes hours on one processor. The price is by the work done, so more of them cost about the same.
const SHRINKER = { vcpu: 8, memoryMib: 16_384, diskMb: 8000 };
const SHRINKER_LESS = { vcpu: 4, memoryMib: 12_288, diskMb: 8000 };     // when that one doesn't start
const SHRINK_STARTS = 3;                // a try that breaks starts over, this often in all
const SHRINK_MS = 10 * 60 * 60_000;     // no film takes longer than this
const LINGER_MS = 4 * 60 * 60_000;      // the old file stays this long at most for whoever is watching it
const LANES = 5;                        // range requests at once (5 parts of PART bytes are held in memory)
const SLOW_AFTER_MS = 2000;             // after this long, a request slower than MIN_BYTES_PER_MS is dropped
const MIN_BYTES_PER_MS = 1000;          // about 1 MB/s
const MAX_SLOW = 15;                    // drops for one part
const MAX_LIMITED = 12;                 // "slow down" answers for one part
const UNPACK_AT_ONCE = 2;               // films made from one zip at the same time
const UNPACK_MS = 5_000;
const PULL_SHARE = 80;                  // of the progress, when there's an MP4 to make too

// It's over, and trying again won't help. The message is for people.
class Over extends Error {}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const minutes = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.max(1, Math.floor(s / 60))} min`);

// Reads a body in pieces of a chosen size.
class Taker {
  constructor(body, onStall) {
    this.onStall = onStall;
    this.left = null;
    this.over = false;
    this.had = null;                      // read already, and to be taken again
    try { this.reader = body.getReader({ mode: 'byob' }); this.byob = true; } catch { this.reader = body.getReader(); }
  }

  async guard(reading) {
    const t = setTimeout(this.onStall, STALL_MS);
    try { return await reading; } finally { clearTimeout(t); }
  }

  // Up to `size` bytes: fewer only at the end.
  async take(size) {
    let buf = new ArrayBuffer(size);
    let n = 0;
    if (this.had) {
      n = Math.min(size, this.had.length);
      new Uint8Array(buf).set(this.had.subarray(0, n));
      this.had = n < this.had.length ? this.had.subarray(n) : null;
    }
    while (n < size && !this.over) {
      if (this.byob) {
        const view = new Uint8Array(buf, n, size - n);
        const min = Math.min(MB, size - n);
        const { value, done } = await this.guard(this.reader.readAtLeast ? this.reader.readAtLeast(min, view) : this.reader.read(view));
        if (value) { buf = value.buffer; n += value.byteLength; }
        if (done) this.over = true;
      } else {
        const chunk = this.left || (await this.guard(this.reader.read())).value;
        this.left = null;
        if (!chunk) { this.over = true; break; }
        const some = chunk.subarray(0, size - n);
        new Uint8Array(buf, n).set(some);
        n += some.length;
        if (some.length < chunk.length) this.left = chunk.subarray(some.length);
      }
    }
    return new Uint8Array(buf, 0, n);
  }

  // Reads `size` more bytes and keeps them for later: all that's kept.
  async sip(size) {
    const before = this.had || new Uint8Array(0);
    this.had = null;
    const more = await this.take(size);
    this.had = new Uint8Array(before.length + more.length);
    this.had.set(before);
    this.had.set(more, before.length);
    return this.had;
  }

  stop() { this.reader.cancel().catch(() => {}); }
}

export class Copier {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.stopped = false;
    this.told = 0;
    this.cut = null;
    this.coolUntil = 0;                   // a host said slow down: no request before this
    this.held = null;                     // { res, taker, sip }: an open link
  }

  // ---------- What it's asked ----------

  async fetch(req) {
    const path = new URL(req.url).pathname;
    const body = await req.json().catch(() => ({}));
    const job = await this.load();
    const { storage } = this.state;
    if (path === '/hold') return Response.json(await this.hold(body).catch((err) => ({ error: String(err?.message || err) })));
    if (path === '/held') return Response.json({ facts: job?.stage === 'hold' && this.held && job.ref === body.ref ? job.facts : null });
    if (path === '/let-go') {
      if (job?.stage === 'hold') await this.letGo();
      return Response.json({ ok: true });
    }
    if (path === '/start') {
      const holding = job?.stage === 'hold' && this.held && job.ref === body.ref;
      if (job && job.stage !== 'hold') return Response.json({ ok: true });
      if (!holding) await this.letGo();
      await this.save({
        id: body.id, kind: body.kind, ref: body.ref, stage: 'pull', convert: body.why === 'unplayable', files: 0, parts: [], tries: 0,
        rooms: body.room ? [{ room: body.room, kind: body.kind, ref: body.ref }] : [],
      });
      // The turn that holds the link goes straight on with it.
      if (!holding) await storage.setAlarm(Date.now());
      return Response.json({ ok: true });
    }
    if (path === '/room') {
      if (job && body.room && !job.rooms.some((r) => r.room === body.room.room && r.ref === body.room.ref)) {
        job.rooms.push(body.room);
        await this.save(job);
      }
      return Response.json({ ok: true });
    }
    if (path === '/again') {
      if (job) await this.again(job, body);
      return Response.json({ ok: true });
    }
    if (path === '/shrink') {
      if (!this.converter()) return Response.json({ error: 'This Sang can’t convert films' });
      if (job?.stage !== 'done' || job.state !== 'ready') return Response.json({ error: 'That copy is busy. Try again in a while' });
      await this.save({ ...job, stage: 'shrink', tries: 0, shrink: { from: body.from, most: body.most, picture: body.picture, until: Date.now() + SHRINK_MS } });
      await storage.setAlarm(Date.now());
      return Response.json({ ok: true });
    }
    // A smaller copy beside the one it's made from: this Copier is the new copy's.
    if (path === '/smaller') {
      if (!this.converter()) return Response.json({ error: 'This Sang can’t convert films' });
      await this.save({
        id: body.id, kind: body.kind, ref: body.ref, stage: 'shrink', state: null, files: 0, parts: [], tries: 0, rooms: [],
        shrink: { from: body.from, source: body.source, most: body.most, picture: body.picture, until: Date.now() + SHRINK_MS },
      });
      await storage.setAlarm(Date.now());
      return Response.json({ ok: true });
    }
    if (path === '/shrink-stop') {
      if (job?.stage === 'shrink') {
        job.shrink.quit = true;
        await this.save(job);
        await storage.setAlarm(Date.now());
      }
      return Response.json({ ok: true });
    }
    if (path === '/stop') {
      this.stopped = true;
      this.held = null;
      this.cut?.abort();
      if (job) {
        await this.drop(job.upload);
        await this.drop(job.outUpload);
        await this.tell(null, { gone: true, end: Boolean(body.end) });
      }
      await this.converter()?.down();
      await storage.deleteAlarm?.();
      await storage.deleteAll();
      this.job = null;
      return Response.json({ ok: true });
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  // Once more: a new link for a copy that stopped partway, a failed one from
  // the start, or a finished one that a device still couldn't play.
  async again(job, { kind, ref, why }) {
    if (job.stage === 'pull' || job.stage === 'convert' || job.stage === 'unpack' || job.stage === 'shrink') return;
    if (kind && ref) Object.assign(job, { kind, ref });
    Object.assign(job, { tries: 0, parts: [], upload: null, over: null });
    if (job.state === 'part') {
      Object.assign(job, { stage: 'pull', kept: job.raw });
      await this.row({ state: 'copying', kind: job.kind, ref: job.ref, error: null, expires_at: null });
    } else if (job.state === 'failed') {
      Object.assign(job, { stage: 'pull', kept: null, raw: null, tail: null, part: null, convert: job.convert || why === 'unplayable' });
      await this.row({ state: 'copying', kind: job.kind, ref: job.ref, got: 0, pct: 0, error: null, expires_at: null });
    } else {
      // An MP4 as it came, which a device couldn't play: maybe only its sound.
      if (job.converted || !this.converter()) return;
      Object.assign(job, { stage: 'convert', convert: true });
      await this.row({ state: 'converting', pct: PULL_SHARE });
    }
    await this.save(job);
    await this.tell();
    await this.state.storage.setAlarm(Date.now());
  }

  // ---------- Holding a link ----------

  async hold({ ref }) {
    const { storage } = this.state;
    const cut = new AbortController();
    this.cut = cut;
    const t = setTimeout(() => cut.abort(), 10_000);
    let res;
    let taker = null;
    let first = new Uint8Array(0);
    try {
      res = await fetch(ref, { headers: { Range: 'bytes=0-' }, redirect: 'follow', signal: cut.signal });
      if (res.ok && res.body) {
        taker = new Taker(res.body, () => cut.abort());
        first = await taker.sip(PRINT_BYTES);
      } else res.body?.cancel().catch(() => {});
    } finally { clearTimeout(t); }
    const facts = await factsOf(res, first);
    // Only a film in one file is worth holding.
    if (!taker || !facts.format || facts.format === 'page' || facts.format === 'hls') {
      taker?.stop();
      return { ...facts, held: false };
    }
    this.held = { res, taker };
    await this.save({ stage: 'hold', ref, facts });
    await storage.setAlarm(Date.now());
    return { ...facts, held: true };
  }

  // Keeps the connection (and this object) awake until it's wanted or let go.
  async holding() {
    const until = Date.now() + HOLD_MS;
    let next = Date.now() + SIP_MS;
    while (this.held && this.job?.stage === 'hold') {
      if (this.stopped || Date.now() > until) return this.letGo();
      if (Date.now() > next) {
        this.held.sip = this.held.taker.sip(SIP);
        if (await this.held.sip.then(() => false, () => true)) return this.letGo();
        next = Date.now() + SIP_MS;
      }
      await wait(250);
    }
    return undefined;
  }

  async letGo() {
    this.held?.taker.stop();
    this.held = null;
    if (this.job?.stage !== 'hold') return;
    this.job = null;
    await this.state.storage.deleteAlarm?.();
    await this.state.storage.deleteAll();
  }

  // ---------- Its turns ----------

  async alarm() {
    let job = await this.load();
    if (job?.stage === 'hold') {
      if (this.held) await this.holding();
      else await this.letGo();              // it was held before a restart
      job = this.job;
    }
    if (!job || job.stage === 'hold' || this.stopped) return;
    this.until = Date.now() + TURN_MS;
    const { stage } = job;
    try {
      if (job.stage === 'pull') await this.pull(job);
      else if (job.stage === 'convert') await this.convert(job);
      else if (job.stage === 'unpack') await this.unpack(job);
      else if (job.stage === 'shrink') await this.shrink(job);
      else if (job.junk?.length) {
        if (job.linger > Date.now() && (await copyById(this.env, job.id))?.used_at > Date.now() - IN_USE_MS) {
          await this.state.storage.setAlarm(Date.now() + 10 * 60_000);
          return;
        }
        job.linger = 0;
        await this.env.FILMS.delete(job.junk);
        job.junk = [];
        await this.save(job);
      }
    } catch (err) {
      if (this.stopped) return;
      if (!(err instanceof Over)) {
        console.error(err);
        if (job.tries < WAITS.length) {
          job.tries++;
          await this.save(job);
          await this.state.storage.setAlarm(Date.now() + WAITS[job.tries - 1] * 1000);
          return;
        }
      }
      if (stage === 'shrink') {
        await this.unshrunk(job, err instanceof Over ? err.message : `Making it smaller didn’t work (${String(err?.message || err).slice(0, 200)})`);
        return;
      }
      const said = err instanceof Over ? err.message : 'The link stopped sending the film';
      if (job.stage === 'pull') await this.salvage(job, said);
      else await this.unmade(job, said, err.hopeless, String(err?.message || err));
    }
  }

  async pull(job) {
    const { env } = this;
    if (!job.upload) {
      job.files++;
      const key = `${folderOf(job.id)}raw-${job.files}.bin`;
      const up = await env.FILMS.createMultipartUpload(key, { httpMetadata: { contentType: 'application/octet-stream' } });
      job.upload = { key, id: up.uploadId };
      job.parts = [];
      await this.save(job);
    }
    const upload = env.FILMS.resumeMultipartUpload(job.upload.key, job.upload.id);
    const got = () => (job.size ? Math.min(job.size, job.parts.length * PART) : job.parts.length * PART);

    // Carrying on with a new link: is it the same film? Then what came before
    // moves over from the bucket, not from the link.
    if (job.kept) {
      if (!job.parts.length) {
        const res = await this.open(job, job.kept.size);
        res.body?.cancel().catch(() => {});
        const size = sizeFrom(res);
        if (size !== job.size) throw new Over('That link is a different file, so it can’t carry on with this copy');
      }
      while (job.parts.length * PART < job.kept.size) {
        const i = job.parts.length;
        const some = await env.FILMS.get(job.kept.key, { range: { offset: i * PART, length: PART } });
        const { partNumber, etag } = await upload.uploadPart(i + 1, some.body);
        job.parts.push({ partNumber, etag });
        await this.progress(job, got());
        if (Date.now() > this.until) return this.nextTurn(job);
      }
    }

    // A zip comes in short range requests, several at once (see pullRanged).
    if (job.kind === 'zip' && job.size > PART && !job.kept && job.parts.length) return this.pullRanged(job, upload);

    // A zip starts in short requests too: one request says how big it is, and the first part is asked for
    // like all the others, so a connection that crawls can't hold up the start.
    if (job.kind === 'zip' && !job.kept && !job.parts.length && !this.held) {
      const probe = await this.open(job, 0);
      probe.body?.cancel().catch(() => {});
      const size = sizeFrom(probe);
      if (probe.status === 206 && size > PART) {
        job.size = size;
        const bytes = await this.fetchPart(job, 1);
        if (!(await this.first(job, bytes, size, probe))) return undefined;
        const { partNumber, etag } = await upload.uploadPart(1, bytes);
        job.parts.push({ partNumber, etag });
        await this.progress(job, got());
        return this.pullRanged(job, upload);
      }
    }

    const offset = job.parts.length * PART;
    if (!job.size || offset < job.size) {
      const { held } = this;
      this.held = null;
      await held?.sip?.catch(() => {});
      const res = held && !offset ? held.res : await this.open(job, offset);
      const size = sizeFrom(res);
      if (job.size && size && size !== job.size) throw new Over('The link gives a different file now');
      const taker = held && !offset ? held.taker : new Taker(res.body, () => this.cut?.abort());
      const pending = [];
      const settle = async (keep) => {
        while (pending.length > keep) {
          const { partNumber, etag } = await pending[0];
          pending.shift();
          job.parts.push({ partNumber, etag });
          job.tries = 0;
          await this.progress(job, got());
        }
      };
      try {
        // It can't start partway: read past what's here already.
        for (let skip = res.status === 206 ? 0 : offset; skip > 0;) skip -= (await taker.take(Math.min(PART, skip))).length || Infinity;
        let n = offset / PART;
        while (!taker.over) {
          const bytes = await taker.take(PART);
          if (!bytes.length) break;
          if (!n && !(await this.first(job, bytes, size, res))) { taker.stop(); return undefined; }
          n++;
          if (job.size && bytes.length < PART && (n - 1) * PART + bytes.length < job.size) throw new Error('The connection dropped');
          if (bytes.length < PART) job.size ||= (n - 1) * PART + bytes.length;
          const sent = upload.uploadPart(n, bytes);
          sent.catch(() => {});
          pending.push(sent);
          await settle(AT_ONCE - 1);
          // The first part says the link allows range requests: the rest comes that way, much faster.
          if (job.kind === 'zip' && n === 1 && res.status === 206 && job.size > PART && !taker.over) {
            await settle(0);
            taker.stop();
            return this.pullRanged(job, upload);
          }
          if (Date.now() > this.until && !taker.over) {
            if (res.status !== 206 && !job.size) continue;     // it would only start again from nothing
            await settle(0);
            taker.stop();
            return this.nextTurn(job);
          }
        }
        await settle(0);
      } catch (err) {
        taker.stop();
        // What did go in still counts.
        await settle(0).catch(() => {});
        throw err;
      }
      if (!job.parts.length) throw new Over('The link sent an empty file');
      if (job.size && job.parts.length * PART < job.size) throw new Error('The connection dropped');
      job.size ||= job.parts.length * PART;
    }

    return this.finishPull(job, upload);
  }

  // Every part is in the bucket: join them, then make the MP4 or call it done.
  async finishPull(job, upload) {
    await upload.complete([...job.parts].sort((a, b) => a.partNumber - b.partNumber));
    const old = job.kept;
    job.raw = { key: job.upload.key, size: job.size };
    job.junk = [...(job.junk || []), ...(old ? [old.key] : [])];
    Object.assign(job, { upload: null, parts: [], kept: null, tries: 0 });
    const make = job.format !== 'zip' && (job.convert || !PLAIN.has(job.format));
    if (make && this.converter()) {
      job.stage = 'convert';
      await this.row({ state: 'converting', got: job.size, pct: PULL_SHARE });
      await this.save(job);
      await this.tell();
      return this.convert(job);
    }
    return this.ready(job, { file: job.raw.key, size: job.size, type: job.format === 'zip' ? 'application/zip' : TYPE_OF[job.format] || 'video/x-matroska' });
  }

  // The rest of a file in parts of PART bytes, each its own short request, LANES at
  // once. A host may hand out some connections at a crawl (about 0.4 MB/s, hours
  // for a big zip) and others at full speed, and a long stream is stuck with the
  // one it got. So a request that's slow after a couple of seconds is dropped and
  // asked again, and a host that says "slow down" (429, 503) is left alone for a
  // while by every lane, longer each time. Parts can end in any order; a restart
  // goes on with the ones that are missing.
  async pullRanged(job, upload) {
    const total = Math.ceil(job.size / PART);
    const have = new Set(job.parts.map((p) => p.partNumber));
    const todo = [];
    for (let n = 1; n <= total; n++) if (!have.has(n)) todo.push(n);
    let failure = null;
    const lane = async () => {
      while (!failure && !this.stopped && todo.length && Date.now() < this.until) {
        const n = todo.shift();
        try {
          const bytes = await this.fetchPart(job, n);
          const { partNumber, etag } = await upload.uploadPart(n, bytes);
          job.parts.push({ partNumber, etag });
          job.tries = 0;
          await this.progress(job, Math.min(job.size, job.parts.length * PART));
        } catch (err) {
          failure ??= err;
        }
      }
    };
    await Promise.all(Array.from({ length: LANES }, lane));
    if (failure) {
      await this.save(job);       // what did go in still counts
      throw failure;
    }
    if (this.stopped) return undefined;
    if (job.parts.length < total) return this.nextTurn(job);
    return this.finishPull(job, upload);
  }

  // Waits out a "slow down" the host gave any lane.
  async cool() {
    while (this.coolUntil > Date.now() && !this.stopped) await wait(Math.min(250, this.coolUntil - Date.now()));
  }

  // Part `n` (from 1) of the file: its bytes, or throws.
  async fetchPart(job, n) {
    const from = (n - 1) * PART;
    const length = Math.min(PART, job.size - from);
    let slow = 0;
    let limited = 0;
    for (;;) {
      await this.cool();
      const cut = new AbortController();
      let timer = setTimeout(() => cut.abort(), STALL_MS);
      try {
        const { url, headers } = this.source(job);
        const res = await fetch(url, { headers: { ...headers, Range: `bytes=${from}-${from + length - 1}` }, redirect: 'follow', signal: cut.signal });
        if (res.status === 429 || res.status === 503 || res.status === 500 || res.status === 408) {
          res.body?.cancel().catch(() => {});
          if (++limited > MAX_LIMITED) throw new Error(`The link kept answering ${res.status}`);
          const pause = Math.min(30_000, 500 * 2 ** Math.min(limited, 6)) * (0.75 + Math.random() / 2);
          this.coolUntil = Math.max(this.coolUntil, Date.now() + pause);
          continue;
        }
        if (res.status !== 206 || !res.body) {
          res.body?.cancel().catch(() => {});
          throw new Over(res.status === 200 ? 'That link stopped allowing partial downloads' : `The link stopped working (${res.status})`);
        }
        const bytes = new Uint8Array(length);
        const reader = res.body.getReader();
        const began = Date.now();
        let got = 0;
        let crawling = false;
        for (;;) {
          clearTimeout(timer);
          timer = setTimeout(() => cut.abort(), STALL_MS);
          const { value, done } = await reader.read();
          if (done) break;
          if (got + value.length > length) throw new Error('The link sent too much');
          bytes.set(value, got);
          got += value.length;
          const took = Date.now() - began;
          if (took > SLOW_AFTER_MS && got < took * MIN_BYTES_PER_MS && got < length) { crawling = true; break; }
        }
        if (crawling) {
          cut.abort();
          if (++slow > MAX_SLOW) throw new Error('The link is too slow');
          await wait(100);
          continue;
        }
        if (got !== length) throw new Error('The connection dropped');
        return bytes;
      } catch (err) {
        // Cut short by this lane (or stalled): another try, from a new connection.
        if (err instanceof Over || this.stopped) throw err;
        if (cut.signal.aborted || err?.name === 'AbortError' || err?.name === 'TimeoutError') {
          if (++slow > MAX_SLOW) throw new Error('The link is too slow');
          continue;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        cut.abort();
      }
    }
  }

  // Ask the link for the film from `offset` on.
  async open(job, offset) {
    this.cut = new AbortController();
    // A film in a zip is read out of it (./zips.js), not from an address.
    if (job.kind === 'link' && parseZipEntry(job.ref)) {
      try { return await openEntry(this.env, job.ref, offset, this.cut.signal); } catch (err) {
        if (err instanceof ZipError) throw new Over(err.message);
        throw err;
      }
    }
    const { url, headers } = this.source(job);
    const t = setTimeout(() => this.cut.abort(), STALL_MS);
    let res;
    try {
      res = await fetch(url, { headers: { ...headers, Range: `bytes=${offset}-` }, redirect: 'follow', signal: this.cut.signal });
    } finally { clearTimeout(t); }
    if (res.ok && res.body) return res;
    res.body?.cancel().catch(() => {});
    if (res.status === 408 || res.status === 429 || res.status >= 500) throw new Error(`The link answered ${res.status}`);
    const drive = job.kind === 'drive_file' && res.status === 403;
    throw new Over(drive ? 'Google won’t send that file right now (too many downloads today)' : `The link stopped working (${res.status})`);
  }

  source({ kind, ref }) {
    const { env } = this;
    if (kind !== 'drive_file') return { url: ref, headers: {} };
    return {
      url: `${env.SANG_DRIVE_API || DRIVE_API}/files/${ref}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(env.SANG_DRIVE_KEY || '')}`,
      headers: { Referer: `${env.SANG_PUBLIC_URL || 'https://localhost'}/` },
    };
  }

  // The first part says what the film is. False when this copy ends here,
  // because there's one of the same file already.
  async first(job, bytes, size, res) {
    const { env } = this;
    // A zip is copied whole (./zips.js), and as it is.
    const zip = job.kind === 'zip';
    if (zip) {
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Over('That link doesn’t send a zip file');
      if ((size || 0) > zipLimit(env)) throw new Over(`That zip is bigger than ${zipLimit(env) / 1e9} GB`);
      job.format = 'zip';
    } else job.format = sniff(bytes);
    if (!zip && (job.format === 'page' || !job.format)) throw new Over('The link doesn’t send a video');
    if (job.format === 'hls') {
      if (job.kind !== 'link' || !this.converter()) throw new Over('That’s a stream in pieces, which can’t be saved here');
      await this.drop(job.upload);
      Object.assign(job, { stage: 'convert', upload: null, parts: [], size: 0, raw: null, tries: 0 });
      await this.nextTurn(job);
      return false;
    }
    job.size = size || 0;
    job.print = await printOf(job.size, bytes);
    const twin = job.print && await env.DB.prepare("SELECT id, state FROM copies WHERE print = ? AND id <> ? AND state <> 'failed' ORDER BY created_at LIMIT 1").bind(job.print, job.id).first();
    if (twin) {
      await env.DB.prepare('UPDATE copy_links SET copy_id = ? WHERE copy_id = ?').bind(twin.id, job.id).run();
      const other = copier(env, twin.id);
      for (const room of job.rooms) await other('/room', { room });
      if (twin.state === 'part' || job.convert) await other('/again', { kind: job.kind, ref: job.ref, why: job.convert ? 'unplayable' : 'asked' });
      await this.drop(job.upload);
      await env.DB.prepare('DELETE FROM copies WHERE id = ?').bind(job.id).run();
      const row = await copyById(env, twin.id);
      for (const r of job.rooms) await this.toRoom(r, { row });
      await this.state.storage.deleteAll();
      this.job = null;
      return false;
    }
    // While an MP4 is made of it, both files are there.
    const space = job.size * (!zip && (job.convert || !PLAIN.has(job.format)) ? 2 : 1);
    if (space && !(await makeSpace(env, space, job.id))) throw new Over('Sang’s storage is full. The admin can clear some space');
    await this.row({ size: job.size, print: job.print, space });
    // An MP4 can say what's in it at the very end. If the link stops halfway,
    // the half that came can't be played without that, so get it now.
    const end = job.format === 'mp4' && res.status === 206 && job.size ? moovAfter(bytes) : 0;
    if (end && end < job.size && job.size - end < MAX_TAIL && this.converter() && !parseZipEntry(job.ref)) {
      const { url, headers } = this.source(job);
      const tail = await fetch(url, { headers: { ...headers, Range: `bytes=${end}-` }, signal: AbortSignal.timeout(STALL_MS) }).catch(() => null);
      if (tail?.status === 206) {
        const key = `${folderOf(job.id)}tail.bin`;
        const all = await tail.arrayBuffer().catch(() => null);
        if (all?.byteLength === job.size - end) {
          await env.FILMS.put(key, all);
          job.tail = { key, at: end };
        }
      } else tail?.body?.cancel().catch(() => {});
    }
    await this.save(job);
    return true;
  }

  // ---------- Making the MP4 ----------

  converter() {
    const { env, state } = this;
    if (env.SANG_CONVERTER_URL) return { up: async () => {}, ask: (path, init) => fetch(env.SANG_CONVERTER_URL + path, init), down: async () => {} };
    const box = state.container;
    if (!box) return null;
    const ask = (path, init) => box.getTcpPort(8080).fetch(`http://converter${path}`, init);
    return {
      ask,
      up: async (instance = CONVERTER) => {
        if (!box.running) {
          box.start({ image: box.images.converter, instance, enableInternet: true });
          box.monitor().catch((err) => console.error('Converter:', err));
        }
        await box.setInactivityTimeout?.(10 * 60_000);
        for (let i = 0; ; i++) {
          try {
            const res = await ask('/health', { signal: AbortSignal.timeout(2000) });
            await res.body?.cancel();
            if (res.ok) return;
          } catch (err) { if (i > 150) throw err; }
          await wait(400);
        }
      },
      down: async () => { if (box.running) await box.destroy().catch(() => {}); },
    };
  }

  /** Runs one job in the converter to its end: its result, or undefined when the turn ran out. */
  async run(job, { part = false } = {}) {
    const { env } = this;
    const { shrink } = job;
    const stream = !shrink && job.format === 'hls';
    const box = this.converter();
    await box.up(!shrink ? CONVERTER : job.tries ? SHRINKER_LESS : SHRINKER);
    if (!job.outUpload) {
      job.starts = (job.starts || 0) + 1;
      job.files++;
      const key = `${folderOf(job.id)}film-${job.files}.mp4`;
      const up = await env.FILMS.createMultipartUpload(key, { httpMetadata: { contentType: 'video/mp4' } });
      job.outUpload = { key, id: up.uploadId };
      const word = hex(24);
      await this.row({ job: JSON.stringify({ word, ...(stream ? {} : shrink ? { in: shrink.from.key, have: shrink.from.size, size: shrink.from.size } : { in: job.raw.key, have: job.raw.size, size: job.size }), out: key, upload: up.uploadId, ...(part && job.tail ? { tail: job.tail } : {}) }) });
      await this.save(job);
      const work = `${String(env.SANG_PUBLIC_URL || '').replace(/\/$/, '')}/api/copy-work/${job.id}/${word}`;
      const sent = await box.ask('/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ in: stream ? job.ref : `${work}/in`, out: `${work}/out`, part, stream, ...(shrink ? { shrink: shrink.most, picture: shrink.picture } : {}) }) });
      if (!sent.ok) { await this.drop(job.outUpload); job.outUpload = null; throw new Error(`The converter answered ${sent.status}`); }
    }
    for (let pause = 250; ; pause = Math.min(TELL_MS, pause * 1.5)) {      // a short film is soon done
      if (this.stopped) return undefined;
      if (shrink?.quit) throw new Over('');
      if (shrink && Date.now() > shrink.until) throw new Over('Making it smaller took too long');
      const now = await box.ask('/status', { signal: AbortSignal.timeout(20_000) }).then((r) => r.json());
      if (now.state === 'done') {
        const key = job.outUpload.key;
        job.starts = 0;
        if (now.fine) await this.drop(job.outUpload);
        else await env.FILMS.resumeMultipartUpload(key, job.outUpload.id).complete(now.parts);
        job.outUpload = null;
        await this.row({ job: null });
        await box.down();
        return { ...now, key };
      }
      if (now.state !== 'running') {
        await this.drop(job.outUpload);
        job.outUpload = null;
        await this.row({ job: null });
        if (now.final) throw Object.assign(new Over(now.error), { hopeless: true });
        const why = now.error || (now.state === 'idle' ? 'the converter started over' : 'the converter stopped');
        if (shrink && job.starts >= SHRINK_STARTS) throw new Over(`Making it smaller kept stopping (${why})`);
        job.tries = Math.max(job.tries, job.starts - 1);
        throw new Error(why);
      }
      // It answers, so whatever didn't work before is over. Only starting again counts (above).
      job.tries = 0;
      if (shrink) {
        if (Date.now() - this.told > SHRINK_TELL_MS) {
          this.told = Date.now();
          await this.row(shrink.source ? { pct: now.pct || 0 } : { shrinking: now.pct || 0 });
          // Being read from counts as being used, so it isn't cleared halfway.
          if (shrink.source) await env.DB.prepare('UPDATE copies SET used_at = ? WHERE id = ?').bind(Date.now(), shrink.source).run();
        }
      } else if (stream) await this.progress(job, now.size || 0, now.pct || 0);
      else if (!part) await this.progress(job, job.size, PULL_SHARE + Math.floor((now.pct || 0) * (100 - PULL_SHARE) / 100));
      if (Date.now() > this.until) { await this.nextTurn(job); return undefined; }
      await wait(pause);
    }
  }

  async convert(job) {
    if (job.over) return this.finishPart(job);
    const made = await this.run(job);
    if (!made) return undefined;
    job.converted = true;
    if (made.fine) return this.ready(job, { file: job.raw.key, size: job.raw.size, type: TYPE_OF[job.format], duration: made.duration });
    if (job.raw) job.junk = [...(job.junk || []), job.raw.key];
    else job.size = made.size;
    return this.ready(job, { file: made.key, size: made.size, type: 'video/mp4', duration: made.duration });
  }

  // The MP4 couldn't be made. The film as it came is still worth having if some
  // device may play it.
  async unmade(job, said, hopeless = false, why = '') {
    if (job.over) return this.clear(job, job.over);
    job.converted = true;
    if (hopeless || !job.raw) return this.clear(job, said);
    await this.row({ note: `It couldn’t be made into an MP4 (${why.slice(0, 200)})` });
    return this.ready(job, { file: job.raw.key, size: job.raw.size, type: TYPE_OF[job.format] || 'video/x-matroska' });
  }

  // ---------- A finished copy, made smaller ----------

  async shrink(job) {
    if (job.shrink.quit) throw new Over('');
    const { from, source } = job.shrink;
    const made = await this.run(job);
    if (!made) return;
    if (made.size >= from.size) {
      job.junk = [...(job.junk || []), made.key];
      throw new Over('It didn’t get any smaller, so it stays as it was');
    }
    if (source) {
      Object.assign(job, { converted: true, shrink: null, size: made.size });
      await this.ready(job, { file: made.key, size: made.size, type: 'video/mp4', duration: made.duration });
      const row = await copyById(this.env, job.id);
      if (row?.owner_id) await keepWatched(this.env, row.owner_id, { kind: job.kind, ref: job.ref, title: row.title });
      return;
    }
    await this.row({ file: made.key, file_size: made.size, space: made.size, type: 'video/mp4', duration: made.duration, shrinking: null, note: null });
    Object.assign(job, { stage: 'done', converted: true, raw: null, shrink: null, tries: 0, junk: [...(job.junk || []), from.key], linger: Date.now() + LINGER_MS });
    await this.save(job);
    await this.tell();
    await this.state.storage.setAlarm(Date.now() + 2 * 60_000);
  }

  // It stays the film it was. `said`: why, or nothing when the admin stopped it.
  async unshrunk(job, said) {
    if (!job.shrink) return undefined;       // stopped already
    if (job.shrink.source) return this.clear(job, said || 'Stopped');
    await this.drop(job.outUpload);
    await this.converter()?.down();
    Object.assign(job, { stage: 'done', outUpload: null, shrink: null, tries: 0, starts: 0 });
    await this.save(job);
    await this.row({ shrinking: null, note: said || null, job: null });
    if (job.junk?.length) await this.state.storage.setAlarm(Date.now() + 2 * 60_000);
    return undefined;
  }

  async ready(job, { file, size, type, duration = null }) {
    const row = await copyById(this.env, job.id);
    if (!row) return;
    const junk = [...new Set([...(job.junk || []), ...(job.part ? [job.part.key] : []), ...(job.tail ? [job.tail.key] : [])])].filter((k) => k !== file);
    // A zip is unpacked next: each video becomes a copy of its own.
    Object.assign(job, { stage: job.format === 'zip' ? 'unpack' : 'done', state: 'ready', raw: file === job.raw?.key ? job.raw : null, part: null, tail: null, junk, tries: 0 });
    await this.save(job);
    await this.row({
      state: 'ready', file, file_size: size, space: size, type, duration, got: job.size, pct: 100, error: null, print: job.print || null,
      ...(row.keep === 'auto' ? { expires_at: goesAt(row) } : {}),
    });
    await this.tell();
    // A little later: someone may still be reading the part they had.
    if (job.stage === 'unpack') await this.state.storage.setAlarm(Date.now());
    else if (junk.length) await this.state.storage.setAlarm(Date.now() + 2 * 60_000);
  }

  // ---------- A zip, unpacked ----------

  // Each video in the zip becomes a copy of its own, read out of the zip in the
  // bucket, two at a time. Once every one is made, the zip goes. If some
  // couldn't be made, the zip stays, because they play from it.
  async unpack(job) {
    const { env } = this;
    const at = (job.unpack ??= { next: 0, active: [], missed: 0, errors: 0 });
    try {
      const row = await copyById(env, job.id);
      if (!row) return;
      const zip = await env.DB.prepare('SELECT id, files FROM zips WHERE url = ? LIMIT 1').bind(job.ref).first();
      const files = zip ? sorted(JSON.parse(zip.files)) : [];
      const keep = (ref) => env.DB.prepare("UPDATE copies SET keep = 'forever', expires_at = NULL WHERE id IN (SELECT copy_id FROM copy_links WHERE kind = 'link' AND ref = ?)").bind(ref).run();
      const still = [];
      for (const a of at.active) {
        const r = await copyById(env, a.id);
        if (r?.state === 'copying' || r?.state === 'converting') { still.push(a); continue; }
        // Made, or the same film was made already (then its row is the other one's).
        const done = r || await env.DB.prepare("SELECT c.state FROM copies c JOIN copy_links cl ON cl.copy_id = c.id WHERE cl.kind = 'link' AND cl.ref = ?").bind(a.ref).first();
        if (done?.state === 'ready') await keep(a.ref); else at.missed++;
      }
      at.active = still;
      while (at.active.length < UNPACK_AT_ONCE && at.next < files.length) {
        const f = files[at.next++];
        const ref = refOf({ id: zip.id }, f);
        try {
          const got = await askForCopy(env, { id: row.owner_id }, { kind: 'link', ref, title: titleOf(f.name).slice(0, 120), why: 'asked', size: f.size });
          await keep(ref);
          if (got.state === 'ready') continue;
          if (got.state === 'copying' || got.state === 'converting') at.active.push({ id: got.id, ref });
          else at.missed++;
        } catch (err) {
          if (!(err instanceof CopyError)) throw err;
          at.missed++;
        }
      }
      if (at.next >= files.length && !at.active.length) return this.unpacked(job, at.missed);
    } catch (err) {
      console.error(err);
      if (++at.errors > 20) return this.unpacked(job, 1);
    }
    await this.save(job);
    await this.state.storage.setAlarm(Date.now() + UNPACK_MS);
    return undefined;
  }

  async unpacked(job, missed) {
    const { env } = this;
    if (missed) {
      Object.assign(job, { stage: 'done' });
      await this.save(job);
      return;
    }
    const files = (await env.FILMS.list({ prefix: folderOf(job.id) })).objects.map((o) => o.key);
    if (files.length) await env.FILMS.delete(files);
    await env.DB.prepare('DELETE FROM copy_links WHERE copy_id = ?').bind(job.id).run();
    await env.DB.prepare('DELETE FROM copies WHERE id = ?').bind(job.id).run();
    this.stopped = true;
    await this.state.storage.deleteAlarm?.();
    await this.state.storage.deleteAll();
    this.job = null;
  }

  // ---------- A link that stopped partway ----------

  async salvage(job, said) {
    const { env } = this;
    // A second try that got no further leaves what was there.
    const back = async () => {
      await this.drop(job.upload);
      Object.assign(job, { stage: 'done', state: 'part', upload: null, parts: [], kept: null, tries: 0 });
      await this.save(job);
      const row = await copyById(env, job.id);
      await this.row({ state: 'part', error: said, expires_at: row ? (row.keep === 'auto' ? goesAt(row) : row.expires_at) : null });
      await this.tell(said);
    };
    if (job.format === 'zip') return this.clear(job, said);       // half a zip is no use
    if (job.kept && job.parts.length * PART <= job.kept.size) return back();
    if (!job.parts.length || !this.converter() || !job.format) return this.clear(job, said);
    try {
      await env.FILMS.resumeMultipartUpload(job.upload.key, job.upload.id).complete(job.parts);
    } catch (err) {
      console.error(err);
      return job.kept ? back() : this.clear(job, said);
    }
    if (job.kept) job.junk = [...(job.junk || []), job.kept.key];
    Object.assign(job, { raw: { key: job.upload.key, size: job.parts.length * PART }, upload: null, parts: [], kept: null, stage: 'convert', over: said, tries: 0 });
    await this.save(job);
    try {
      return await this.finishPart(job);
    } catch (err) {
      if (this.stopped) return undefined;
      console.error(err);
      return this.clear(job, said);
    }
  }

  async finishPart(job) {
    const made = await this.run(job, { part: true });
    if (!made) return undefined;
    const said = job.over;
    if (!(made.duration >= WORTH_KEEPING)) return this.clear(job, said);
    const row = await copyById(this.env, job.id);
    if (!row) return undefined;
    if (job.part) job.junk = [...(job.junk || []), job.part.key];
    Object.assign(job, { stage: 'done', state: 'part', over: null, part: { key: made.key, size: made.size } });
    await this.save(job);
    await this.row({
      state: 'part', file: made.key, file_size: made.size, type: 'video/mp4', duration: made.duration, got: job.raw.size, error: said,
      space: made.size + job.raw.size + (job.tail ? job.size - job.tail.at : 0),
      ...(row.keep === 'auto' ? { expires_at: goesAt(row) } : {}),
    });
    await this.tell(`The copy of “${row.title}” stopped at ${minutes(made.duration)}. Everyone can watch up to there. To carry on, paste a new link to the same file.`);
    if (job.junk?.length) await this.state.storage.setAlarm(Date.now() + 2 * 60_000);
    return undefined;
  }

  // Nothing worth keeping: the files go, and the row says why for a day.
  async clear(job, said) {
    const { env } = this;
    await this.drop(job.upload);
    await this.drop(job.outUpload);
    await this.converter()?.down();
    const files = (await env.FILMS.list({ prefix: folderOf(job.id) })).objects.map((o) => o.key);
    if (files.length) await env.FILMS.delete(files);
    Object.assign(job, { stage: 'done', state: 'failed', upload: null, outUpload: null, parts: [], raw: null, kept: null, part: null, tail: null, junk: [], over: null });
    await this.save(job);
    await this.row({ state: 'failed', error: said, file: null, file_size: 0, space: 0, got: 0, pct: 0, job: null, expires_at: Date.now() + 86_400_000 });
    await this.tell();
  }

  // ---------- Small things ----------

  async load() {
    this.job ??= (await this.state.storage.get('job')) || null;
    return this.job;
  }

  async save(job) {
    this.job = job;
    if (!this.stopped) await this.state.storage.put('job', job);
  }

  async nextTurn(job) {
    await this.save(job);
    await this.state.storage.setAlarm(Date.now());
  }

  async drop(upload) {
    if (upload) await this.env.FILMS.resumeMultipartUpload(upload.key, upload.id).abort().catch(() => {});
  }

  async row(set) {
    if (this.stopped) return;
    const names = Object.keys(set);
    await this.env.DB.prepare(`UPDATE copies SET ${names.map((n) => `${n} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(set), Date.now(), this.job.id).run();
  }

  // How far it is, for D1 and the rooms: not more than every couple of seconds.
  async progress(job, got, pct = null) {
    if (Date.now() - this.told < TELL_MS) return;
    this.told = Date.now();
    const make = job.format !== 'zip' && (job.convert || !PLAIN.has(job.format));
    const of = job.size ? Math.min(99, Math.floor((got / job.size) * (make && this.converter() ? PULL_SHARE : 100))) : 0;
    if (job.kind === 'zip' && got > zipLimit(this.env)) throw new Over(`That zip is bigger than ${zipLimit(this.env) / 1e9} GB`);
    if (!job.size) {
      if (!(await makeSpace(this.env, got, job.id))) throw new Over('Sang’s storage is full. The admin can clear some space');
      await this.row({ space: got });
    }
    await this.save(job);
    await this.row({ got, pct: pct ?? of });
    await this.tell();
  }

  async tell(say = null, more = {}) {
    if (!this.job?.rooms.length) return;
    const row = more.gone ? null : await copyById(this.env, this.job.id);
    if (!row && !more.gone) return;
    await Promise.all(this.job.rooms.map((r) => this.toRoom(r, { ...more, ...(row ? { row } : {}), ...(say ? { say } : {}) })));
  }

  async toRoom(r, msg) {
    try {
      await this.env.ROOMS.get(this.env.ROOMS.idFromName(r.room)).fetch(new Request('https://room/copy', {
        method: 'POST', headers: { 'X-Sang-Room': r.room, 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: r.kind, ref: r.ref, id: this.job?.id, ...msg }),
      }));
    } catch (err) { console.error(err); }
  }
}
