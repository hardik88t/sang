// Drive films a browser can't take as they are (an MKV, say). Each device
// does this itself, with no server involved:
// - check(): reads the start of the file straight from Drive to see what's
//   inside, and says whether this browser plays it as it is;
// - prepare(): otherwise downloads it from Drive onto this device, remuxes
//   it to MP4 here (the video is copied, never encoded again; the sound too
//   when this browser plays it, else it becomes AAC or Opus) and returns the
//   MP4 to play. The MP4 is kept, so playing it again is instant.
// The remuxing is mediabunny's (MPL-2.0), loaded only when it's needed.
const VENDOR = '/vendor/mediabunny/';
let mb = null;
const lib = () => (mb ??= import(VENDOR + 'mediabunny.mjs'));
const extras = {};
const extra = (name) => (extras[name] ??= import(`${VENDOR}${name}.mjs`));

const video = document.createElement('video');
const DIR = 'sang-prepared';
const KEEP = 3;                                    // prepared films kept on the device
const INDEX = 'sang-prepared';                     // localStorage: key -> { size, at, title }

export class PrepareError extends Error {}

// What's in a file, read from its start: { format, video, audio, asIs }.
// video and audio are { codec, string } (string: the codecs= parameter).
export async function check(src) {
  const { Input, UrlSource, ALL_FORMATS } = await lib();
  const input = new Input({ source: new UrlSource(src, { getRetryDelay: (n) => (n < 3 ? 2 ** n : null) }), formats: ALL_FORMATS });
  try {
    let format;
    try { format = await input.getFormat(); } catch { throw new PrepareError('This file isn’t a kind Sang can read (it reads MKV, MP4, WebM and MOV).'); }
    const v = await input.getPrimaryVideoTrack();
    const a = await input.getPrimaryAudioTrack();
    if (!v) throw new PrepareError('There’s no video in that file.');
    const out = {
      format: format.mimeType,
      video: { codec: v.codec, string: await v.getCodecParameterString() },
      audio: a ? { codec: a.codec, string: await a.getCodecParameterString() } : null,
    };
    const codecs = [out.video.string, out.audio?.string].filter(Boolean).join(', ');
    out.asIs = Boolean(out.video.string) && video.canPlayType(`${format.mimeType}; codecs="${codecs}"`) !== '';
    return out;
  } finally {
    input.dispose();
  }
}

const plays = (kind, string) => Boolean(string) && video.canPlayType(`${kind}/mp4; codecs="${string}"`) !== '';

// The sound to make when this browser can't play the file's own.
async function soundCodec(m) {
  for (const [codec, string] of [['aac', 'mp4a.40.2'], ['opus', 'opus']]) {
    if (plays('audio', string) && await m.canEncodeAudio(codec).catch(() => false)) return codec;
  }
  // No AAC encoder in this browser (Chrome on Linux, say): bring one.
  (await extra('aac-encoder')).registerAacEncoder();
  return 'aac';
}

async function folder() {
  if (!navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    // Writing a file here needs createWritable (not in every Safari yet).
    if (!('createWritable' in FileSystemFileHandle.prototype)) return null;
    return dir;
  } catch { return null; }
}
const index = () => { try { return JSON.parse(localStorage.getItem(INDEX)) || {}; } catch { return {}; } };
const saveIndex = (i) => { try { localStorage.setItem(INDEX, JSON.stringify(i)); } catch { /* full: it is only an index */ } };
const fileName = (key) => key.replace(/[^\w-]+/g, '_').slice(0, 120);

// A film prepared before, still on the device: a File, or null.
export async function prepared(key) {
  const had = index()[key];
  const dir = had && await folder();
  if (!dir) return null;
  try {
    const file = await (await dir.getFileHandle(fileName(key) + '.mp4')).getFile();
    if (file.size !== had.size) return null;
    saveIndex({ ...index(), [key]: { ...had, at: Date.now() } });
    return file;
  } catch { return null; }
}

// Downloads src (Range requests, picking up where a dropped connection left
// off) into a File on the device, or into memory when there's no room for files.
async function download(src, size, dir, name, onProgress, signal) {
  const handle = dir && await dir.getFileHandle(name, { create: true });
  const out = handle ? await handle.createWritable() : null;
  const parts = [];
  let got = 0, tries = 0;
  try {
    while (!size || got < size) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      let res;
      try {
        res = await fetch(src, { headers: { Range: `bytes=${got}-` }, signal });
        if (res.status === 403 || res.status === 404) {
          const data = await res.json().catch(() => ({}));
          const reason = data?.error?.errors?.[0]?.reason || '';
          throw new PrepareError(/downloadQuotaExceeded|rateLimit/.test(reason)
            ? 'Google is limiting downloads of that file for now (too many today). Try again later.'
            : `Drive refused the download (${res.status}${reason ? `, ${reason}` : ''}).`);
        }
        if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
        if (res.status === 200 && got) { got = 0; parts.length = 0; if (out) await out.truncate(0); }
        if (!size) size = Number(res.headers.get('Content-Length')) || 0;
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (out) await out.write({ type: 'write', position: got, data: value }); else parts.push(value);
          got += value.byteLength;
          tries = 0;
          onProgress(size ? got / size : 0);
        }
        if (!size) break;
      } catch (err) {
        if (err instanceof PrepareError || signal.aborted) throw err;
        if (++tries > 6) throw new PrepareError('The download from Google Drive kept failing. Check the connection and try again.');
        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** tries, 20000)));
      }
    }
    if (out) { await out.close(); return handle.getFile(); }
    return new Blob(parts);
  } catch (err) {
    if (out) await out.abort().catch(() => {});
    throw err;
  }
}

// Downloads and remuxes a Drive film; returns the MP4 as a File (or Blob).
// onProgress(step, fraction): step is 'download' or 'remux'.
export async function prepare({ key, src, size, title, plan }, onProgress, signal) {
  const m = await lib();
  if (!plays('video', plan.video.string)) {
    throw new PrepareError(`This device can’t play its video (${plan.video.codec.toUpperCase()}), even as an MP4.`);
  }
  // The sound: copied when this browser plays it, else made into AAC or Opus.
  const keepSound = !plan.audio || plays('audio', plan.audio.string);
  let sound = null;
  if (!keepSound) {
    if (['ac3', 'eac3'].includes(plan.audio.codec)) (await extra('ac3')).registerAc3Decoder();
    if (plan.audio.codec === 'dts') (await extra('dts')).registerDtsDecoder();
    sound = await soundCodec(m);
  }

  const dir = await folder();
  const base = fileName(key);
  await tidy(dir, key);
  const original = await download(src, size, dir, base + '.download', (f) => onProgress('download', f), signal);

  const handle = dir && await dir.getFileHandle(base + '.mp4', { create: true });
  const writable = handle && await handle.createWritable();
  const target = writable ? new m.StreamTarget(writable, { chunked: true }) : new m.BufferTarget();
  const input = new m.Input({ source: new m.BlobSource(original), formats: m.ALL_FORMATS });
  const output = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: writable ? false : 'in-memory' }), target });
  let conversion;
  try {
    conversion = await m.Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: { forceTranscode: false },
      audio: keepSound ? {} : { codec: sound, numberOfChannels: 2, bitrate: 192_000, forceTranscode: true },
      showWarnings: false,
    });
    if (!conversion.isValid) {
      const why = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join(', ');
      throw new PrepareError(`Couldn’t make an MP4 of it on this device (${why || 'unknown reason'}).`);
    }
    const lostSound = conversion.discardedTracks.some((d) => d.track.type === 'audio');
    conversion.onProgress = (f) => onProgress('remux', f);
    const stop = () => conversion.cancel();
    signal.addEventListener('abort', stop);
    try { await conversion.execute(); } finally { signal.removeEventListener('abort', stop); }
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    const file = writable ? await handle.getFile() : new Blob([target.buffer], { type: 'video/mp4' });
    if (dir) {
      saveIndex({ ...index(), [key]: { size: file.size, at: Date.now(), title } });
      await dir.removeEntry(base + '.download').catch(() => {});
    }
    return { file, lostSound };
  } catch (err) {
    if (writable) await writable.abort().catch(() => {});
    if (dir) {
      await dir.removeEntry(base + '.mp4').catch(() => {});
      await dir.removeEntry(base + '.download').catch(() => {});
    }
    if (err instanceof PrepareError || err?.name === 'AbortError' || signal.aborted) throw err;
    console.error(err);
    throw new PrepareError(`Couldn’t make an MP4 of it on this device (${err?.message || err}).`);
  } finally {
    input.dispose();
  }
}

// Keeps the last few prepared films (by when they were last played) and
// drops half-finished files, making room for the one about to be prepared.
async function tidy(dir, keep) {
  if (!dir) return;
  const i = index();
  const old = Object.entries(i).filter(([k]) => k !== keep).sort((a, b) => b[1].at - a[1].at).slice(KEEP - 1);
  for (const [k] of old) { delete i[k]; await dir.removeEntry(fileName(k) + '.mp4').catch(() => {}); }
  saveIndex(i);
  const wanted = new Set(Object.keys(i).map((k) => fileName(k) + '.mp4'));
  for await (const name of dir.keys()) if (!wanted.has(name)) await dir.removeEntry(name).catch(() => {});
}
