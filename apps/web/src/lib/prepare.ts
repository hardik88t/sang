// On-device Drive MKV -> MP4 remuxer (mediabunny, loaded lazily from /vendor/mediabunny/).
// - check(): peeks at the file's container/codecs straight from Drive to see if this browser plays it as-is.
// - prepare(): downloads from Drive onto this device, copies video & transcodes unsupported audio (AC-3/E-AC-3/DTS)
//   into AAC/Opus MP4 cached in OPFS so replays are instant.

const VENDOR = '/vendor/mediabunny/';
let mbPromise: Promise<any> | null = null;
const extraPromises: Record<string, Promise<any>> = {};

export const loadMb = () => (mbPromise ??= import(/* @vite-ignore */ `${VENDOR}mediabunny.mjs`));
export const loadExtra = (name: string) =>
  (extraPromises[name] ??= import(/* @vite-ignore */ `${VENDOR}${name}.mjs`));

const probeVideo = typeof document !== 'undefined' ? document.createElement('video') : null;
const DIR = 'sang-prepared';
const KEEP = 3;
const INDEX_KEY = 'sang-prepared';

export class PrepareError extends Error {}

export interface MediaPlan {
  format: string;
  video: { codec: string; string: string };
  audio: { codec: string; string: string } | null;
  asIs: boolean;
}

export async function checkDriveMedia(src: string): Promise<MediaPlan> {
  const { Input, UrlSource, ALL_FORMATS } = await loadMb();
  const input = new Input({
    source: new UrlSource(src, { getRetryDelay: (n: number) => (n < 3 ? 2 ** n : null) }),
    formats: ALL_FORMATS,
  });
  try {
    let format: any;
    try {
      format = await input.getFormat();
    } catch {
      throw new PrepareError('This file isn’t a kind Sang can read (it reads MKV, MP4, WebM and MOV).');
    }
    const v = await input.getPrimaryVideoTrack();
    const a = await input.getPrimaryAudioTrack();
    if (!v) throw new PrepareError('There’s no video in that file.');
    const vStr = await v.getCodecParameterString();
    const aStr = a ? await a.getCodecParameterString() : '';
    const codecs = [vStr, aStr].filter(Boolean).join(', ');
    const asIs = Boolean(vStr && probeVideo?.canPlayType(`${format.mimeType}; codecs="${codecs}"`) !== '');
    return {
      format: format.mimeType,
      video: { codec: v.codec, string: vStr },
      audio: a ? { codec: a.codec, string: aStr } : null,
      asIs,
    };
  } finally {
    input.dispose();
  }
}

function plays(kind: 'video' | 'audio', codecString: string): boolean {
  return Boolean(codecString && probeVideo?.canPlayType(`${kind}/mp4; codecs="${codecString}"`) !== '');
}

async function pickAudioCodec(m: any): Promise<string> {
  for (const [codec, str] of [
    ['aac', 'mp4a.40.2'],
    ['opus', 'opus'],
  ] as const) {
    if (plays('audio', str) && (await m.canEncodeAudio(codec).catch(() => false))) return codec;
  }
  const aacEnc = await loadExtra('aac-encoder');
  aacEnc.registerAacEncoder();
  return 'aac';
}

async function getFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    if (!('createWritable' in FileSystemFileHandle.prototype)) return null;
    return dir;
  } catch {
    return null;
  }
}

interface IndexEntry {
  size: number;
  at: number;
  title?: string;
  /** Its owner asked to keep it: only they delete it. */
  kept?: boolean;
  /** Which of the original's audio tracks it holds, in order. Older copies hold just the main one and don't say. */
  tracks?: number[];
}

function readIndex(): Record<string, IndexEntry> {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveIndex(i: Record<string, IndexEntry>): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(i));
  } catch { /* ignore */ }
}

function fileName(key: string): string {
  return key.replace(/[^\w-]+/g, '_').slice(0, 120);
}

export interface PreparedFilmEntry {
  key: string;
  title: string;
  size: number;
  at: number;
  kept: boolean;
}

export function keepPreparedFilm(key: string): void {
  const idx = readIndex();
  if (idx[key]) saveIndex({ ...idx, [key]: { ...idx[key], kept: true } });
}

export async function listPreparedFilms(): Promise<PreparedFilmEntry[]> {
  const idx = readIndex();
  const dir = await getFolder();
  if (!dir) return [];
  const out: PreparedFilmEntry[] = [];
  for (const [key, entry] of Object.entries(idx)) {
    try {
      const fh = await dir.getFileHandle(`${fileName(key)}.mp4`);
      const file = await fh.getFile();
      if (file.size > 0) {
        out.push({
          key,
          title: entry.title || key,
          size: file.size,
          at: entry.at || 0,
          kept: Boolean(entry.kept),
        });
      }
    } catch { /* pruned or missing */ }
  }
  return out.sort((a, b) => b.at - a.at);
}

export async function deletePreparedFilm(key: string): Promise<void> {
  const idx = readIndex();
  delete idx[key];
  saveIndex(idx);
  const dir = await getFolder();
  if (dir) await dir.removeEntry(`${fileName(key)}.mp4`).catch(() => {});
}

export async function getPreparedFilm(key: string): Promise<File | null> {
  const idx = readIndex();
  const had = idx[key];
  const dir = had ? await getFolder() : null;
  if (!dir || !had) return null;
  try {
    const fh = await dir.getFileHandle(`${fileName(key)}.mp4`);
    const file = await fh.getFile();
    if (file.size !== had.size) return null;
    saveIndex({ ...idx, [key]: { ...had, at: Date.now() } });
    return file;
  } catch {
    return null;
  }
}

/** The original's audio track numbers inside a prepared copy; null for a copy made before Sang kept them all. */
export const preparedTracks = (key: string): number[] | null => readIndex()[key]?.tracks || null;

async function tidy(dir: FileSystemDirectoryHandle | null, keep: string): Promise<void> {
  if (!dir) return;
  const idx = readIndex();
  const old = Object.entries(idx)
    .filter(([k, e]) => k !== keep && !e.kept)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(KEEP - 1);
  for (const [k] of old) {
    delete idx[k];
    await dir.removeEntry(`${fileName(k)}.mp4`).catch(() => {});
  }
  saveIndex(idx);
  const wanted = new Set(Object.keys(idx).map((k) => `${fileName(k)}.mp4`));
  const iter = (dir as unknown as { keys?: () => AsyncIterable<string> }).keys?.();
  if (iter) {
    for await (const name of iter) {
      if (!wanted.has(name)) await dir.removeEntry(name).catch(() => {});
    }
  }
}

const MAX_MEM_PREPARE_BYTES = 400 * 1024 * 1024;

async function downloadSource(
  src: string,
  expectedSize: number,
  dir: FileSystemDirectoryHandle | null,
  name: string,
  onProgress: (frac: number) => void,
  signal: AbortSignal,
): Promise<Blob | File> {
  if (!dir && expectedSize > MAX_MEM_PREPARE_BYTES) {
    throw new PrepareError('This browser lacks private disk storage (OPFS) for files over 400 MB. Try Chrome or download on PC.');
  }
  const handle = dir ? await dir.getFileHandle(name, { create: true }) : null;
  const out = handle ? await handle.createWritable() : null;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = expectedSize || 0;
  let got = 0;
  let tries = 0;
  try {
    while (!size || got < size) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const ctl = new AbortController();
      const stop = () => ctl.abort();
      signal.addEventListener('abort', stop);
      const dog = window.SangFilms?.watchdog(ctl);   // a silent connection: ask again from here
      try {
        const res = await fetch(src, { headers: { Range: `bytes=${got}-` }, signal: ctl.signal });
        dog?.poke();
        if (res.status === 403 || res.status === 404 || res.status === 429) {
          const raw = await res.text().catch(() => '');
          if (/<title>\s*Sorry|unusual traffic|automated queries/i.test(raw)) {
            throw new PrepareError('Google has paused Drive downloads for this network after too many requests. Try mobile data, or wait a few hours.');
          }
          let data: any = {};
          try { data = JSON.parse(raw); } catch { /* not JSON */ }
          const reason = data?.error?.errors?.[0]?.reason || '';
          throw new PrepareError(
            reason === 'downloadQuotaExceeded'
              ? 'Google Drive hit this file’s 24-hour download limit. Make a copy in Drive or play a saved copy over P2P.'
              : /rateLimit|userRateLimit/.test(reason) || res.status === 429
                ? 'Google Drive briefly rate-limited requests — wait ~1–2 minutes and tap Retry.'
                : `Drive refused the download (${res.status}${reason ? `, ${reason}` : ''}).`,
          );
        }
        if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
        if (res.status === 200 && got) {
          got = 0;
          parts.length = 0;
          if (out) await out.truncate(0);
        }
        if (!size) size = Number(res.headers.get('Content-Length')) || 0;
        const reader = res.body?.getReader();
        if (!reader) throw new Error('No response body');
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          dog?.poke();
          if (out) await out.write({ type: 'write', position: got, data: value });
          else parts.push(value);
          got += value.byteLength;
          tries = 0;
          onProgress(size ? Math.min(1, got / size) : 0);
        }
        if (!size) break;
      } catch (err) {
        if (err instanceof PrepareError || signal.aborted) throw err;
        dog?.stop();
        if (++tries > 6) {
          throw new PrepareError('The download from Google Drive kept failing. Check your connection and try again.');
        }
        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** tries, 20_000)));
      } finally {
        dog?.stop();
        signal.removeEventListener('abort', stop);
      }
    }
    if (out && handle) {
      await out.close();
      return handle.getFile();
    }
    return new Blob(parts);
  } catch (err) {
    if (out) await out.abort().catch(() => {});
    throw err;
  }
}

export async function prepareDriveFilm(
  opts: { key: string; src: string; size?: number; title?: string; plan: MediaPlan },
  onProgress: (step: 'download' | 'remux', fraction: number) => void,
  signal: AbortSignal,
): Promise<{ file: File | Blob; lostSound: boolean; tracks: number[] }> {
  const m = await loadMb();
  if (!plays('video', opts.plan.video.string)) {
    throw new PrepareError(`This device can’t play its video (${opts.plan.video.codec.toUpperCase()}), even as an MP4.`);
  }
  const keepSound = !opts.plan.audio || plays('audio', opts.plan.audio.string);
  let sound: string | null = null;
  if (!keepSound && opts.plan.audio) {
    if (['ac3', 'eac3'].includes(opts.plan.audio.codec)) (await loadExtra('ac3')).registerAc3Decoder();
    if (opts.plan.audio.codec === 'dts') (await loadExtra('dts')).registerDtsDecoder();
    sound = await pickAudioCodec(m);
  }

  const dir = await getFolder();
  const base = fileName(opts.key);
  await tidy(dir, opts.key);
  const original = await downloadSource(
    opts.src,
    opts.size || 0,
    dir,
    `${base}.download`,
    (f) => onProgress('download', f),
    signal,
  );

  const handle = dir ? await dir.getFileHandle(`${base}.mp4`, { create: true }) : null;
  const writable = handle ? await handle.createWritable() : null;
  const target = writable ? new m.StreamTarget(writable, { chunked: true }) : new m.BufferTarget();
  const input = new m.Input({ source: new m.BlobSource(original), formats: m.ALL_FORMATS });
  const output = new m.Output({
    format: new m.Mp4OutputFormat({ fastStart: writable ? false : 'in-memory' }),
    target,
  });

  try {
    // The main sound first, since that's the one browsers play, then every other
    // language that fits in an MP4 as it is. The rest are read from the original
    // when someone picks them, instead of making everyone wait for them here.
    const mainVideo = await input.getPrimaryVideoTrack();
    const mainAudio = await input.getPrimaryAudioTrack();
    const fits: string[] = output.format.getSupportedAudioCodecs();
    const conversion = await m.Conversion.init({
      input,
      output,
      tracks: 'all',
      video: (t: any) => (t.number === mainVideo?.number ? { forceTranscode: false } : { discard: true }),
      audio: async (t: any) => {
        if (t.number === mainAudio?.number) {
          return keepSound ? {} : { codec: sound, numberOfChannels: 2, bitrate: 192_000, forceTranscode: true };
        }
        return t.number > (mainAudio?.number ?? 0) && fits.includes(await t.getCodec()) ? {} : { discard: true };
      },
      showWarnings: false,
    });
    if (!conversion.isValid) {
      const why = conversion.discardedTracks.map((d: any) => `${d.track.type}: ${d.reason}`).join(', ');
      throw new PrepareError(`Couldn’t make an MP4 of it on this device (${why || 'unknown reason'}).`);
    }
    const tracks: number[] = conversion.utilizedTracks.filter((t: any) => t.type === 'audio').map((t: any) => t.number);
    const lostSound = Boolean(mainAudio) && !tracks.includes(mainAudio.number);
    conversion.onProgress = (f: number) => onProgress('remux', f);
    const stop = () => conversion.cancel();
    signal.addEventListener('abort', stop);
    try {
      await conversion.execute();
    } finally {
      signal.removeEventListener('abort', stop);
    }
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    const file: File | Blob =
      writable && handle ? await handle.getFile() : new Blob([target.buffer], { type: 'video/mp4' });
    if (dir) {
      saveIndex({ ...readIndex(), [opts.key]: { size: file.size, at: Date.now(), title: opts.title, tracks } });
      await dir.removeEntry(`${base}.download`).catch(() => {});
    }
    return { file, lostSound, tracks };
  } catch (err: any) {
    if (writable) await writable.abort().catch(() => {});
    if (dir) {
      await dir.removeEntry(`${base}.mp4`).catch(() => {});
      await dir.removeEntry(`${base}.download`).catch(() => {});
    }
    if (err instanceof PrepareError || err?.name === 'AbortError' || signal.aborted) throw err;
    throw new PrepareError(`Couldn’t make an MP4 of it on this device (${err?.message || err}).`);
  } finally {
    input.dispose();
  }
}
