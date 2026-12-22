// Download manager: saves whole films ahead, one at a time, into the same
// saved-films store a room's saver fills (filmstore.js: one Cache Storage
// cache per film, keyed by the exact address a room loads). So a downloaded
// film shows in Saved, plays offline in the Solo player, and a room playing it
// reads it from this device instead of the network (sw.js).
//
// - One film at a time, through createFilmSaver in Full mode: one long Range
//   request from the first missing piece, pieces already saved are never
//   fetched again (so a press after a reload carries on where it stopped).
// - Google Drive 403/429 stops that film at once (no retries); two refusals in
//   a row stop the other Drive films waiting too. A full disk stops the queue.
// - State lives in this module (survives moving between pages) and the queue
//   is kept in localStorage, so a reload carries on with it.
import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { formatBytes, type MovieItem } from '@sang/core';
import { api } from './api';
import { canSaveFilms, createFilmSaver, driveFilmSrc, type SaveStatus } from './saver';

export interface DownloadJob {
  /** The film's key, as rooms and recent progress name it ("drive:<id>" or a PC path). */
  movie: string;
  title: string;
  duration?: number;
  size?: number;
  /** Set for a film already partly saved: its saved address (cache key), whose meta is already stored. */
  src?: string;
}

export type DownloadState = 'queued' | 'downloading' | 'paused' | 'done' | 'error';

export interface DownloadInfo {
  movie: string;
  title: string;
  state: DownloadState;
  pct: number;
  error?: string;
  /** What was asked for, to try again. */
  job: DownloadJob;
}

export interface DownloadsSnapshot {
  items: ReadonlyMap<string, DownloadInfo>;
  /** Goes up each time a film finishes, so pages can list saved films again. */
  finished: number;
}

const STORE = 'sang-downloads';
// Same test as the servers (sources.js DRIVE_PLAYABLE): anything else a room
// remuxes on the device first, so its raw bytes are no use saved.
const DRIVE_PLAYABLE = /\.(mp4|m4v|webm|mov)$/i;
const NEEDS_PREP = 'This Drive video gets converted on the device when played, so it can’t be downloaded as it is';

const items = new Map<string, DownloadInfo>();
const queue: DownloadJob[] = [];
const listeners = new Set<() => void>();
let snapshot: DownloadsSnapshot = { items: new Map(), finished: 0 };
let finished = 0;
let running = false;
let askedPersist = false;
let driveRefusals = 0;
let cancelActive: (() => void) | null = null;
let activeMovie: string | null = null;

let onStatus: (st: SaveStatus | null) => void = () => {};
let saver: ReturnType<typeof createFilmSaver> | null = null;
const getSaver = () => (saver ??= createFilmSaver((st) => onStatus(st)));

class DownloadError extends Error {
  reason?: SaveStatus['reason'];
  constructor(message: string, reason?: SaveStatus['reason']) {
    super(message);
    this.reason = reason;
  }
}

let persisted = '';
function persist() {
  const kept = ({ movie, title, duration, size, src }: DownloadJob) => ({ movie, title, duration, size, src });
  const paused = [...items.values()].filter((d) => d.state === 'paused');
  const text = JSON.stringify([...queue.map(kept), ...paused.map((d) => ({ ...kept(d.job), paused: d.pct }))]);
  if (text === persisted) return; // progress alone changes nothing kept
  persisted = text;
  try {
    if (queue.length || paused.length) localStorage.setItem(STORE, text);
    else localStorage.removeItem(STORE);
  } catch { /* quota */ }
}

function emit() {
  snapshot = { items: new Map(items), finished };
  persist();
  for (const fn of listeners) fn();
}

function set(movie: string, patch: Partial<DownloadInfo>) {
  const prev = items.get(movie);
  if (!prev) return; // cancelled
  items.set(movie, { ...prev, ...patch });
  emit();
}

export function subscribeDownloads(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getDownloads(): DownloadsSnapshot {
  return snapshot;
}

export function useDownloads(): DownloadsSnapshot {
  return useSyncExternalStore(subscribeDownloads, getDownloads, getDownloads);
}

/** Whether downloads can work here at all (https, not localhost, Cache Storage). */
export function downloadsSupported(): boolean {
  return canSaveFilms();
}

/** The download for a film card, or null for what can't be saved (YouTube, links, live streams, not yet converted). */
export function downloadJobFor(m: MovieItem, title?: string): DownloadJob | null {
  if (m.yt || m.link || /^(yt|url|link|p2p):/.test(m.path)) return null;
  const base = { title: title || m.name, ...(m.duration ? { duration: m.duration } : {}) };
  const size = m.size ? { size: m.size } : {};
  if (m.drive || m.path.startsWith('drive:')) return m.playable === false ? null : { movie: m.path, ...base, ...size };
  const path = m.playable ? m.path : m.convertedTo;
  if (!path || /\.m3u8$/i.test(path)) return null;
  // A converted copy is another file: its size isn't the original's.
  return { movie: path, ...base, ...(path === m.path ? size : {}) };
}

export function isDownloading(movie: string): boolean {
  const s = items.get(movie)?.state;
  return s === 'queued' || s === 'downloading';
}

/** Queue films; returns how many were added (ones already waiting or downloading are skipped). */
export function enqueueDownloads(jobs: DownloadJob[]): number {
  if (!canSaveFilms()) {
    toast.error('Downloads work on Sang’s https address, not on localhost');
    return 0;
  }
  if (!askedPersist) {
    askedPersist = true;
    // Ask the browser not to clear saved films when space runs low.
    void navigator.storage?.persist?.().catch(() => false);
  }
  let added = 0;
  for (const job of jobs) {
    if (isDownloading(job.movie) || queue.some((q) => q.movie === job.movie)) continue;
    const was = items.get(job.movie);
    queue.push({ ...job }); // its own copy: this press, not an earlier one of the same film
    items.set(job.movie, { movie: job.movie, title: job.title, state: 'queued', pct: was?.state === 'paused' ? was.pct : 0, job });
    added++;
  }
  if (added) {
    driveRefusals = 0;
    emit();
    void pump();
  }
  return added;
}

export function enqueueDownload(job: DownloadJob): void {
  if (enqueueDownloads([job])) {
    toast.success(queue.length > 1 ? `“${job.title}” will download after the others` : `Downloading “${job.title}” for offline watching`);
  }
}

/** Stop a download where it is. enqueueDownload carries on from there, after any others waiting. */
export function pauseDownload(movie: string): void {
  if (!isDownloading(movie)) return;
  const i = queue.findIndex((q) => q.movie === movie);
  if (i >= 0) queue.splice(i, 1);
  if (movie === activeMovie) cancelActive?.();
  set(movie, { state: 'paused' });
}

/** Stop and forget these downloads. Pieces already saved stay (Saved lists them; a new press carries on). */
export function cancelDownloads(movies: string[]): void {
  let changed = false;
  for (const movie of movies) {
    const i = queue.findIndex((q) => q.movie === movie);
    if (i >= 0) queue.splice(i, 1);
    if (movie === activeMovie) cancelActive?.();
    if (items.delete(movie)) changed = true;
  }
  if (changed) emit();
}

export function cancelDownload(movie: string): void {
  cancelDownloads([movie]);
}

/** A film's src and version, exactly as a room would load and prime it, so the saved copy is the one a room finds. */
async function resolve(job: DownloadJob): Promise<{ src: string; size?: number; etag?: string; type?: string }> {
  if (job.src) return { src: job.src };
  const known = await api.filmSource(job.movie);
  if (known) {
    if (known.prepare) throw new DownloadError(NEEDS_PREP);
    if (/\.m3u8(\?|$)/i.test(known.src)) throw new DownloadError('Live streams can’t be downloaded');
    return { src: known.src, size: known.size, etag: known.version, type: known.type };
  }
  if (job.movie.startsWith('drive:')) {
    const id = job.movie.slice(6);
    const src = await driveFilmSrc(id);
    if (!src) throw new DownloadError('Play any Google Drive film in a room once on this device, then Drive downloads work');
    const key = new URL(src).searchParams.get('key') || '';
    // The same question the servers ask Drive (sources.js lookUpDrive), so the
    // version matches what a room primes and the saved copy is kept.
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${id}?fields=name,mimeType,size,md5Checksum,modifiedTime&supportsAllDrives=true&key=${encodeURIComponent(key)}`,
      { cache: 'no-store' },
    ).catch(() => null);
    if (!res) throw new DownloadError('Couldn’t reach Google Drive: check your connection', 'failed');
    if (res.status === 403 || res.status === 429) throw new DownloadError('Google Drive is refusing downloads of this film right now. Try again later', 'refused');
    if (res.status === 404) throw new DownloadError('Drive says this film doesn’t exist or isn’t shared any more');
    if (!res.ok) throw new DownloadError(`Google Drive refused (${res.status})`, 'failed');
    const data = (await res.json().catch(() => ({}))) as { name?: string; mimeType?: string; size?: string; md5Checksum?: string; modifiedTime?: string };
    if (data.name && !DRIVE_PLAYABLE.test(data.name)) throw new DownloadError(NEEDS_PREP);
    const size = Number(data.size) || 0;
    if (!size) throw new DownloadError('Drive didn’t say how big this film is, so it can’t be saved');
    return {
      src,
      size,
      etag: `drive:${data.md5Checksum || data.modifiedTime || ''}`,
      type: /^video\//.test(data.mimeType || '') ? data.mimeType : 'video/mp4',
    };
  }
  // A film on the PC: the saver asks the server (HEAD) for its size and ETag.
  return { src: `/media/${job.movie.split('/').map(encodeURIComponent).join('/')}` };
}

const reasonText = (reason: SaveStatus['reason']) =>
  reason === 'quota'
    ? 'Storage is full on this device. Remove some downloads and try again'
    : reason === 'refused'
      ? 'Google Drive refused this download (it may be over its daily limit). Try again later'
      : reason === 'limited'
        ? 'Google Drive is limiting downloads right now. Try again later'
        : 'The download failed. Check your connection and try again';

// True once the whole film is here; false when it was paused or cancelled on the way.
function runOne(job: DownloadJob): Promise<boolean> {
  return (async () => {
    const target = await resolve(job);
    if (!queue.includes(job)) return false; // paused or cancelled while asking
    const s = getSaver();
    return new Promise<boolean>((done, fail) => {
      let settled = false;
      let best = -1;
      let fails = 0;
      const finish = (err?: DownloadError | null, whole = false) => {
        if (settled) return;
        settled = true;
        onStatus = () => {};
        cancelActive = null;
        if (err) fail(err);
        else done(whole);
      };
      cancelActive = () => {
        finish();
        s.stop();
      };
      onStatus = (st) => {
        if (settled || !st) return;
        if (st.state === 'saving' || st.state === 'buffered') {
          if (st.pct > best) {
            best = st.pct;
            fails = 0;
            set(job.movie, { state: 'downloading', pct: st.pct });
          }
          return;
        }
        if (st.state === 'saved') {
          set(job.movie, { state: 'downloading', pct: 100 });
          finish(null, true);
          return;
        }
        if (st.state === 'off') {
          s.stop();
          finish(new DownloadError('This film can’t be saved on this device'));
          return;
        }
        // An error: Drive refusals and a full disk stop at once; anything
        // else the saver retries itself, up to three times without progress.
        if (st.reason === 'failed' && ++fails < 3) return;
        s.stop();
        finish(new DownloadError(reasonText(st.reason), st.reason));
      };
      void s
        .start(target.src, { movie: job.movie, title: job.title, ...(job.duration ? { duration: job.duration } : {}) }, {
          forceFull: true,
          ...(target.size ? { size: target.size } : {}),
          ...(target.etag ? { etag: target.etag } : {}),
          ...(target.type ? { type: target.type } : {}),
        })
        // The saver ended without a last word (finish does nothing if one came).
        .then(() => finish(new DownloadError('The download stopped. Try again')))
        .catch(() => finish(new DownloadError(reasonText('failed'))));
    });
  })();
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const job = queue[0]!;
      activeMovie = job.movie;
      set(job.movie, { state: 'downloading', title: job.title });
      try {
        if (await runOne(job)) {
          driveRefusals = 0;
          finished++;
          set(job.movie, { state: 'done', pct: 100 });
          toast.success(`Downloaded “${job.title}”`);
        }
      } catch (err) {
        const e = err instanceof DownloadError ? err : new DownloadError(reasonText('failed'));
        if (queue.includes(job)) {
          set(job.movie, { state: 'error', error: e.message });
          toast.error(`“${job.title}”: ${e.message}`);
        }
        const drop = (pred: (q: DownloadJob) => boolean, why: string) => {
          for (const q of queue.filter((x) => x !== job && pred(x))) {
            queue.splice(queue.indexOf(q), 1);
            set(q.movie, { state: 'error', error: why });
          }
        };
        if (e.reason === 'quota') drop(() => true, reasonText('quota'));
        if (e.reason === 'refused' || e.reason === 'limited') {
          if (++driveRefusals >= 2) drop((q) => q.movie.startsWith('drive:'), reasonText(e.reason));
        }
      } finally {
        activeMovie = null;
        const i = queue.indexOf(job);
        if (i >= 0) queue.splice(i, 1);
        emit();
      }
    }
  } finally {
    running = false;
  }
}

/** Films still waiting, with their total size when known (for "Download all"). */
export function sizeOf(jobs: DownloadJob[]): { bytes: number; known: boolean } {
  let bytes = 0;
  let known = true;
  for (const j of jobs) {
    if (j.size && j.size > 0) bytes += j.size;
    else known = false;
  }
  return { bytes, known };
}

/** Queue every film given (skipping saved ones), with a heads-up when they won't fit. */
export async function downloadAll(jobs: DownloadJob[], label: string): Promise<void> {
  if (!jobs.length) {
    toast.info(`Everything in ${label} is already downloaded`);
    return;
  }
  const { bytes } = sizeOf(jobs);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const free = est?.quota != null && est.usage != null ? est.quota - est.usage : null;
  const added = enqueueDownloads(jobs);
  if (!added) return;
  const size = bytes ? ` (${formatBytes(bytes)})` : '';
  toast.success(`Downloading ${added} ${added === 1 ? 'film' : 'films'}${size} from ${label}, one at a time`);
  if (free != null && bytes > free) {
    toast.warning(`That’s more than the ${formatBytes(free)} this device has free: downloads stop when it fills up`);
  }
}

// A reload carries on with the films that were waiting.
(() => {
  if (typeof window === 'undefined') return;
  let saved: (DownloadJob & { paused?: number })[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '[]');
    saved = Array.isArray(raw) ? raw.filter((j) => j && typeof j.movie === 'string' && typeof j.title === 'string') : [];
  } catch { /* ignore */ }
  if (!saved.length) return;
  for (const { paused, ...job } of saved) {
    if (paused !== undefined) {
      items.set(job.movie, { movie: job.movie, title: job.title, state: 'paused', pct: Number(paused) || 0, job });
      continue;
    }
    queue.push(job);
    items.set(job.movie, { movie: job.movie, title: job.title, state: 'queued', pct: 0, job });
  }
  snapshot = { items: new Map(items), finished };
  if (!queue.length) return;
  const go = () => {
    if (!navigator.onLine) {
      window.addEventListener('online', go, { once: true });
      return;
    }
    setTimeout(() => void pump(), 2000);
  };
  go();
})();
