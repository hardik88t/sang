// Works out which files in the library a browser can play, and converts the
// rest (MKV, HEVC, AC3, …) to MP4 in SANG_DIR, apart from the original, which
// is never touched. One conversion runs at a time; others wait in a queue.
//
// Converting changes as little as it can:
// - Video the asking browser can play inside an MP4 (H.264, and HEVC, AV1 or
//   VP9 when it says it plays them, as Chrome on Android does) is copied as
//   it is: same picture, about the same size.
// - Otherwise it is encoded to H.264 (with the NVIDIA encoder when there is
//   one), never above the original's own bitrate.
// - AAC and MP3 sound is copied; anything else becomes AAC stereo.
// - A result much bigger than the original is thrown away as a failure, so a
//   conversion can't balloon a file.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const PLAY_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov']);
const PLAY_VIDEO = new Set(['h264', 'vp8', 'vp9', 'av1']);
const PLAY_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis']);
const COPY_AUDIO = new Set(['aac', 'mp3']);          // sound that goes into an MP4 as it is
const KEEP_VIDEO = new Set(['hevc', 'av1', 'vp9']);  // copied when the asking browser plays it
const MAX_GROWTH = 1.15;                             // a result bigger than this times the original fails
const LANG = new Intl.DisplayNames(['en'], { type: 'language' });
const TEXT_SUBS = new Set(['subrip', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);

function run(cmd, args, { onStdout } = {}) {
  return new Promise((resolve) => {
    let proc;
    try { proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return resolve({ code: -1, out: '', err: 'not found' }); }
    let out = '', err = '';
    proc.stdout.on('data', (d) => { out += d; onStdout?.(d.toString()); if (out.length > 1e6) out = out.slice(-1e5); });
    proc.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    proc.on('error', () => resolve({ code: -1, out, err: 'not found' }));
    proc.on('close', (code) => resolve({ code, out, err, proc }));
    run.last = proc;
  });
}

// The server says where files live: keyOf(full) names a file as the library
// does, resolve(key) finds it again, and targetFor(full) is where its
// converted copy goes (in SANG_DIR, apart from the originals).
export function createConverter({ keyOf, resolve, targetFor, onUpdate, stateFile, encoder: forced = process.env.WATCH_PARTY_ENCODER }) {
  const probes = new Map();      // full path -> { key, info }
  const jobs = new Map();        // rel path -> { state, pct, eta, error, proc, cancelled }
  const queue = [];
  let encoderP = null;
  let busy = false;

  function encoder() {
    if (forced) return Promise.resolve(forced);
    encoderP ??= run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x240:d=0.2', '-c:v', 'h264_nvenc', '-f', 'null', '-'])
      .then((r) => (r.code === 0 ? 'h264_nvenc' : 'libx264'));
    return encoderP;
  }

  async function probe(full) {
    let st;
    try { st = await fsp.stat(full); } catch { return null; }
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = probes.get(full);
    if (hit?.key === key) return hit.info;
    const r = await run('ffprobe', ['-v', 'error', '-show_entries',
      'format=duration,bit_rate:stream=index,codec_type,codec_name,pix_fmt,channels,bit_rate:stream_disposition=attached_pic,default:stream_tags=language,title,BPS,BPS-eng',
      '-of', 'json', full]);
    let info = null;
    if (r.code === 0) {
      try {
        const j = JSON.parse(r.out);
        const streams = j.streams || [];
        const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
        const audios = streams.filter((s) => s.codec_type === 'audio');
        const subs = streams.filter((s) => s.codec_type === 'subtitle' && TEXT_SUBS.has(s.codec_name));
        // The default-flagged track first: that is the one the MP4 gets.
        const byDefault = (a, b) => (b.disposition?.default || 0) - (a.disposition?.default || 0);
        audios.sort(byDefault); subs.sort(byDefault);
        info = { duration: Number(j.format?.duration) || 0, bitRate: Number(j.format?.bit_rate) || 0, size: st.size, video, audio: audios[0], audios, sub: subs[0], subs };
      } catch { info = null; }
    }
    probes.set(full, { key, info });
    return info;
  }

  // Can a browser play this file as it is? When unsure (no ffprobe), go by extension.
  function playable(ext, info) {
    if (!PLAY_EXT.has(ext)) return false;
    if (!info) return true;
    if (!info.video || !PLAY_VIDEO.has(info.video.codec_name)) return false;
    if (info.video.codec_name === 'h264' && info.video.pix_fmt && !/^yuvj?420p$/.test(info.video.pix_fmt)) return false;
    return !info.audio || PLAY_AUDIO.has(info.audio.codec_name);
  }

  // Status of one file for the library list.
  async function describe(rel, full) {
    const ext = path.extname(full).toLowerCase();
    const info = await probe(full);
    const job = jobs.get(rel);
    const out = { playable: playable(ext, info), duration: info?.duration || 0 };
    // What's inside, so a browser can check for itself (a phone plays HEVC that a PC can't).
    if (info?.video) out.codecs = { video: info.video.codec_name, tenBit: Boolean(info.video.pix_fmt?.includes('10')), audio: info.audio?.codec_name || null, container: PLAY_EXT.has(ext) };
    if (!out.playable) {
      const target = targetFor(full);
      if (fs.existsSync(target)) out.convertedTo = keyOf(target);
      out.reason = !info ? 'unknown format'
        : [info.video && !PLAY_VIDEO.has(info.video.codec_name) && info.video.codec_name.toUpperCase(),
          info.video?.pix_fmt?.includes('10') && '10-bit',
          info.audio && !PLAY_AUDIO.has(info.audio.codec_name) && info.audio.codec_name.toUpperCase(),
          !PLAY_EXT.has(ext) && ext.slice(1).toUpperCase()].filter(Boolean).join(', ');
    }
    if (job) out.job = publicJob(job);
    return out;
  }

  const publicJob = (j) => ({ state: j.state, pct: j.pct, eta: j.eta, error: j.error, encoder: j.encoder });

  function emit(rel) {
    const j = jobs.get(rel);
    onUpdate?.({ path: rel, ...(j ? publicJob(j) : { state: 'none' }) });
    save();
  }

  // Queued and running conversions are written down, so a restart of the
  // server (or the PC) picks them up again instead of dropping them.
  let saved = '';
  function save() {
    if (!stateFile) return;
    const todo = JSON.stringify([...jobs].filter(([, j]) => ['queued', 'running'].includes(j.state)).map(([rel, j]) => (j.keep ? { rel, keep: true } : rel)));
    if (todo === saved) return;
    saved = todo;
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      // Written whole or not at all: a reader never sees half a file.
      fs.writeFileSync(stateFile + '.tmp', todo);
      fs.renameSync(stateFile + '.tmp', stateFile);
    } catch { /* not fatal: the queue just won't survive a restart */ }
  }

  function resume() {
    let todo;
    try { todo = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return; }
    if (!Array.isArray(todo)) return;
    for (const item of todo) {
      const { rel, keep } = typeof item === 'string' ? { rel: item, keep: false } : item || {};
      if (typeof rel !== 'string') continue;
      const full = resolve(rel);
      if (!full || !fs.existsSync(full) || fs.existsSync(targetFor(full))) continue;
      start(rel, full, { keep });
    }
    save();
  }

  // keep: the asking browser plays this file's video codec in an MP4, so the
  // video can be copied rather than encoded again.
  function start(rel, full, { keep = false } = {}) {
    if (jobs.has(rel) && ['queued', 'running'].includes(jobs.get(rel).state)) return false;
    jobs.set(rel, { state: 'queued', pct: 0, eta: null, error: null, keep: Boolean(keep) });
    queue.push({ rel, full, keep: Boolean(keep) });
    emit(rel);
    kick();
    return true;
  }

  function cancel(rel) {
    const j = jobs.get(rel);
    if (!j) return;
    const qi = queue.findIndex((q) => q.rel === rel);
    if (qi !== -1) queue.splice(qi, 1);
    j.cancelled = true;
    // A running one is cleaned up by convert() once ffmpeg has stopped, and
    // reported then, so the list never shows a half-written file as gone.
    if (j.state === 'running') { j.proc?.kill('SIGKILL'); return; }
    jobs.delete(rel);
    emit(rel);
  }

  // Is this still the job the list holds for rel? (A cancelled one may have
  // been replaced by a new start of the same file.)
  const current = (rel, job) => jobs.get(rel) === job;

  async function next() {
    if (busy || !queue.length) return;
    busy = true;
    const { rel, full, keep } = queue.shift();
    const job = jobs.get(rel);
    try {
      if (job && !job.cancelled) await convert(rel, full, job, keep);
    } catch (err) {
      console.error(`convert: ${rel}:`, err?.message || err);
      if (job && current(rel, job)) {
        Object.assign(job, { state: 'failed', error: 'The conversion stopped unexpectedly', proc: null });
        emit(rel);
      }
    } finally {
      busy = false;
      kick();
    }
  }
  const kick = () => { next().catch((err) => console.error('convert:', err?.message || err)); };

  // Bits per second of one stream: its own figure, else MKV's BPS tag.
  const rateOf = (s) => Number(s?.bit_rate) || Number(s?.tags?.BPS) || Number(s?.tags?.['BPS-eng']) || 0;
  // A stream's bitrate measured from its packets, for files that don't say
  // (ffprobe reads the whole file, but only to count: a few seconds).
  async function measuredRate(full, stream, duration) {
    if (!duration) return 0;
    const r = await run('ffprobe', ['-v', 'error', '-select_streams', String(stream.index), '-show_entries', 'packet=size', '-of', 'csv=p=0', full]);
    if (r.code !== 0) return 0;
    let bytes = 0;
    for (const line of r.out.split('\n')) bytes += Number(line) || 0;
    return (bytes * 8) / duration;
  }
  // The video's bitrate: as stated, else the whole file's less its sound.
  async function videoRate(full, info) {
    const own = rateOf(info.video);
    if (own) return own;
    const total = info.bitRate || (info.duration ? (info.size * 8) / info.duration : 0);
    let sound = 0;
    for (const a of info.audios) sound += rateOf(a) || await measuredRate(full, a, info.duration);
    return Math.max(100_000, total - sound);
  }

  async function convert(rel, full, job, keep = false) {
    const info = await probe(full);
    if (job.cancelled) return;          // cancelled while it was looked at: cancel() said so
    if (!info?.video) { Object.assign(job, { state: 'failed', error: 'No video stream found' }); return emit(rel); }
    const target = targetFor(full);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const part = path.join(path.dirname(target), `.${path.basename(target)}.part`);
    const enc = await encoder();
    const codec = info.video.codec_name;
    const copyVideo = (codec === 'h264' && /^yuvj?420p$/.test(info.video.pix_fmt || '')) || (keep && KEEP_VIDEO.has(codec));
    // Encoding: quality-based, but capped at the original's bitrate.
    const cap = copyVideo ? 0 : Math.round(await videoRate(full, info));
    const capArgs = ['-maxrate', String(cap), '-bufsize', String(cap * 2)];
    const video = copyVideo ? ['-c:v', 'copy', ...(codec === 'hevc' ? ['-tag:v', 'hvc1'] : [])]
      : enc === 'h264_nvenc'
        ? ['-vf', 'format=yuv420p', '-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '21', '-b:v', String(Math.round(cap * 0.85)), ...capArgs, '-profile:v', 'high']
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...capArgs, '-pix_fmt', 'yuv420p'];
    const soundRate = Math.min(192_000, Math.max(96_000, rateOf(info.audio) || 192_000));
    const audio = !info.audio ? []
      : COPY_AUDIO.has(info.audio.codec_name) ? ['-map', `0:${info.audio.index}`, '-c:a', 'copy']
        : ['-map', `0:${info.audio.index}`, '-c:a', 'aac', '-ac', '2', '-b:a', String(soundRate)];
    const args = ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', full,
      '-map', `0:${info.video.index}`, ...audio, ...video,
      '-sn', '-dn', '-map_metadata', '-1', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', '-f', 'mp4', part];

    // Cancelled while getting ready (it was no longer in the queue, but not
    // running yet either): never start ffmpeg for it.
    if (job.cancelled) return;
    Object.assign(job, { state: 'running', encoder: copyVideo ? 'copy' : enc, pct: 0 });
    console.log(`convert: ${rel}: video ${copyVideo ? `copied (${codec})` : `${enc}, at most ${(cap / 1e6).toFixed(2)} Mbit/s`}, sound ${!info.audio ? 'none' : COPY_AUDIO.has(info.audio.codec_name) ? 'copied' : 'AAC'}`);
    emit(rel);
    let lastEmit = 0, outTime = 0, speed = 0;
    const p = run('ffmpeg', args, {
      onStdout: (chunk) => {
        for (const line of chunk.split('\n')) {
          const [k, v] = line.split('=');
          if (k === 'out_time_us' || k === 'out_time_ms') outTime = Number(v) / 1e6;
          if (k === 'speed') speed = parseFloat(v) || speed;
        }
        if (info.duration) {
          job.pct = Math.min(99.9, (outTime / info.duration) * 100);
          job.eta = speed > 0 ? Math.round((info.duration - outTime) / speed) : null;
        }
        if (Date.now() - lastEmit > 1000) { lastEmit = Date.now(); emit(rel); }
      },
    });
    job.proc = run.last;
    const r = await p;
    job.proc = null;
    if (job.cancelled) {
      await fsp.rm(part, { force: true });
      if (!current(rel, job)) return;   // started again meanwhile: leave the new one be
      jobs.delete(rel);
      return emit(rel);
    }
    if (r.code !== 0) {
      await fsp.rm(part, { force: true });
      Object.assign(job, { state: 'failed', error: (r.err.trim().split('\n').pop() || `ffmpeg exited ${r.code}`).slice(0, 300) });
      return emit(rel);
    }
    // Never keep a conversion that came out much bigger than the original.
    const outSize = (await fsp.stat(part)).size;
    if (outSize > info.size * MAX_GROWTH) {
      await fsp.rm(part, { force: true });
      const mb = (b) => (b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`);
      Object.assign(job, { state: 'failed', error: `It came out at ${mb(outSize)}, bigger than the original's ${mb(info.size)}, so it wasn't kept` });
      return emit(rel);
    }
    await fsp.rename(part, target);

    // Subtitles: the first text track becomes "Film.vtt", the rest "Film.<language>.vtt".
    // Other languages to listen in become "Film.<language>.m4a", which the player
    // can play in step with the video.
    const base = target.slice(0, -4);
    const used = new Set();
    const extra = async (stream, file, codec) => {
      if (fs.existsSync(file)) return;
      const tmp = path.join(path.dirname(file), `.${path.basename(file)}.part`);
      const s = await run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', full, '-map', `0:${stream.index}`, ...codec, tmp]);
      if (s.code === 0) await fsp.rename(tmp, file); else await fsp.rm(tmp, { force: true });
    };
    for (const [i, sub] of info.subs.entries()) {
      const label = trackLabel(sub, i, used);
      if (i > 0) { await extra(sub, `${base}.${label}.vtt`, ['-f', 'webvtt']); continue; }
      // "Film.vtt" keeps its plain name; its language goes on the WEBVTT line.
      const vtt = `${base}.vtt`;
      const had = fs.existsSync(vtt);
      await extra(sub, vtt, ['-f', 'webvtt']);
      if (!had && fs.existsSync(vtt)) {
        const text = await fsp.readFile(vtt, 'utf8');
        await fsp.writeFile(vtt, text.replace(/^(\uFEFF)?WEBVTT[^\n]*/, `WEBVTT ${label}`));
      }
    }
    const usedAudio = new Set([trackLabel(info.audios[0] || {}, 0, new Set())]);
    for (const a of info.audios.slice(1)) {
      if (job.cancelled) break;
      await extra(a, `${base}.${trackLabel(a, info.audios.indexOf(a), usedAudio)}.m4a`, ['-vn', '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-f', 'mp4']);
    }
    Object.assign(job, { state: 'done', pct: 100, eta: 0 });
    if (!current(rel, job)) return;
    emit(rel);
    jobs.delete(rel);
  }

  // A short, file-name-safe name for a track: its language, else its title.
  function trackLabel(s, i, used) {
    let name = '';
    const lang = s.tags?.language;
    if (lang && lang !== 'und') { try { name = LANG.of(lang); } catch { name = ''; } }
    if (!name || name === lang || name === 'root') name = s.tags?.title || `Track ${i + 1}`;
    name = name.replace(/[\\/:*?"<>|.]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || `Track ${i + 1}`;
    let out = name, n = 2;
    while (used.has(out)) out = `${name} ${n++}`;
    used.add(out);
    return out;
  }

  // Next tick, so the caller has finished setting up before updates arrive.
  if (stateFile) setImmediate(resume);
  // What's converting and what waits, for the bar widget: running first, then in queue order.
  function list() {
    const order = [...jobs].filter(([, j]) => ['queued', 'running'].includes(j.state))
      .sort(([a, ja], [b, jb]) => (ja.state === 'running' ? -1 : jb.state === 'running' ? 1 : queue.findIndex((q) => q.rel === a) - queue.findIndex((q) => q.rel === b)));
    return order.map(([rel, j]) => ({ path: rel, ...publicJob(j) }));
  }

  return { describe, start, cancel, list, probeFile: probe };
}
