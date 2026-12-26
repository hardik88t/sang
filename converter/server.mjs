// Turns one film into an MP4 browsers play, for a copy in Sang's storage
// (worker/src/copier.js starts it, in a Cloudflare Container).
//
// The picture is copied, never made again. Every audio track is kept, in order
// and with its language; only those browsers can't play (Dolby, DTS and such)
// are made into AAC. ffmpeg reads the film over HTTP and writes the MP4 to disk,
// from where it goes up in parts as it grows: a part's space on the disk is given
// back once it's up, so the disk can be much smaller than the film. The first
// part goes last, because ffmpeg comes back to it at the end.
//
//   GET  /health
//   POST /jobs    { in, out, part, stream }   `part`: the film stops partway, so make what's there
//                 `stream`: `in` is an HLS playlist (.m3u8), read from its own site piece by piece
//   GET  /status  { state: idle | running | done | failed, pct, … }
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PART = Number(process.env.PART_MB || 16) * 1024 * 1024;
const SAFE = 1024 * 1024;               // the end of the file ffmpeg may still be writing
const FULL = Number(process.env.DISK_MB || 4000) * 1024 * 1024;   // past this, ffmpeg waits for the uploads
const PLAY_VIDEO = new Set(['h264', 'hevc', 'av1', 'vp9']);
const PLAY_AUDIO = new Set(['aac', 'mp3', 'opus', 'flac']);

let now = { state: 'idle' };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `${cmd} stopped (${code})`))));
  });
}

const probe = async (file, args = []) => JSON.parse(await run('ffprobe', ['-v', 'error', ...args, '-show_streams', '-show_format', '-show_programs', '-of', 'json', file]));

class Hopeless extends Error {}

// ---------- A stream in pieces (HLS) ----------

// Only the web, never a file here. Sites name their pieces anything (.jpg, .html),
// and ffmpeg versions differ in what they call allowing that.
let streamArgs = null;
async function argsForStream() {
  if (!streamArgs) {
    const knows = await run('ffmpeg', ['-hide_banner', '-h', 'demuxer=hls']);
    streamArgs = ['-protocol_whitelist', 'http,https,tls,tcp,crypto,data', '-allowed_extensions', 'ALL'];
    for (const [name, value] of [['allowed_segment_extensions', 'ALL'], ['extension_picky', '0'], ['seg_max_retry', '5']]) {
      if (knows.includes(`-${name} `)) streamArgs.push(`-${name}`, value);
    }
  }
  return streamArgs;
}

async function playlist(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`The stream answered ${res.status}`);
  if (!text.trimStart().startsWith('#EXTM3U')) throw new Hopeless('The link doesn’t send a video');
  return { text, url: res.url || url };
}

// A stream that never ends, or that's locked to its own player, can't be saved.
async function checkStream(url) {
  const top = await playlist(url);
  const lines = top.text.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF'));
  const first = at < 0 ? null : lines.slice(at + 1).find((l) => l.trim() && !l.startsWith('#'));
  const inner = first ? await playlist(new URL(first.trim(), top.url).href) : top;
  const keys = `${top.text}\n${inner.text}`.match(/^#EXT-X-(SESSION-)?KEY:.*$/gm) || [];
  if (keys.some((k) => /METHOD=SAMPLE-AES/.test(k) || /KEYFORMAT="(?!identity")/.test(k))) throw new Hopeless('That stream is locked by its site, so it can’t be saved');
  if (!/^#EXT-X-ENDLIST/m.test(inner.text)) throw new Hopeless('That’s a live stream, which can’t be saved');
}

// The best picture browsers play, with the sound that goes with it: a stream
// lists every size it comes in, each with its own.
function bestOf(about) {
  const good = about.streams.filter((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && PLAY_VIDEO.has(s.codec_name));
  const rate = (s) => Number(s.tags?.variant_bitrate || s.bit_rate) || 0;
  const video = good.sort((a, b) => (b.height || 0) - (a.height || 0) || rate(b) - rate(a))[0];
  const its = video && about.programs?.find((p) => p.streams.some((s) => s.index === video.index));
  return its ? about.streams.filter((s) => s === video || (s.codec_type !== 'video' && its.streams.some((x) => x.index === s.index))) : about.streams;
}

async function job({ in: source, out, part, stream }) {
  const dir = await fs.mkdtemp(path.join(process.env.WORK_DIR || os.tmpdir(), 'film-'));
  const file = path.join(dir, 'film.mp4');
  try {
    if (stream) await checkStream(source);
    const reading = stream ? await argsForStream() : part ? [] : ['-reconnect', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '20'];
    const about = await probe(source, stream ? reading : []);
    if (stream) about.streams = bestOf(about);
    const video = about.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const audio = about.streams.filter((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'unknown');
    if (!video) throw new Hopeless('There’s no picture in that file');
    if (!PLAY_VIDEO.has(video.codec_name)) throw new Hopeless(`Browsers can’t play this film’s picture (${video.codec_name})`);
    const length = Number(about.format.duration) || 0;
    const format = about.format.format_name || '';
    // An MP4 or WebM whose sound plays already needs nothing.
    if (!part && !stream && /mp4|webm/.test(format) && audio.every((a) => PLAY_AUDIO.has(a.codec_name) || (format.includes('webm') && a.codec_name === 'vorbis'))
      && (format.includes('mp4') || ['vp9', 'av1'].includes(video.codec_name))) {
      return { state: 'done', fine: true, duration: length };
    }
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', stream ? 'warning' : 'error', '-y', '-fflags', '+genpts',
      ...reading,
      '-i', source, '-map', `0:${video.index}`, ...audio.flatMap((a) => ['-map', `0:${a.index}`]),
      '-c', 'copy', ...(video.codec_name === 'hevc' ? ['-tag:v', 'hvc1'] : []),
      ...audio.flatMap((a, i) => (PLAY_AUDIO.has(a.codec_name) ? [] : [
        `-c:a:${i}`, 'aac', `-aac_coder:a:${i}`, 'fast', `-b:a:${i}`, a.channels > 2 ? '384k' : '192k', ...(a.channels > 6 ? [`-ac:a:${i}`, '6'] : []),
      ])),
      '-map_metadata', '0', '-map_chapters', '-1', '-sn', '-dn', '-max_muxing_queue_size', '4096', '-strict', '-2',
      '-progress', 'pipe:1', '-f', 'mp4', file,
    ];
    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    // ffmpeg leaves out a piece it can't get and carries on. A film with holes isn't saved.
    let hole = false;
    ff.stderr.on('data', (d) => {
      err = (err + d).slice(-2000);
      if (stream && !hole && /failed too many times, skipping|Failed to open segment/i.test(err)) { hole = true; ff.kill('SIGKILL'); }
    });
    ff.stdout.on('data', (d) => {
      const at = /out_time_us=(\d+)/.exec(String(d));
      if (at && length) now.pct = Math.min(99, Math.floor(Number(at[1]) / 1e4 / length));
    });
    let over = null;
    const done = new Promise((resolve) => { ff.on('error', () => resolve(-1)); ff.on('close', (code) => resolve(code ?? -1)); });
    done.then((code) => { over = code; });

    const parts = [];
    let handle = null;
    let paused = false;
    try {
      const send = async (n, size) => {
        const bytes = Buffer.alloc(size);
        for (let got = 0; got < size;) {
          const { bytesRead } = await handle.read(bytes, got, size - got, (n - 1) * PART + got);
          if (!bytesRead) throw new Error('The disk lost some of the film');
          got += bytesRead;
        }
        for (let tries = 0; ; tries++) {
          const res = await fetch(`${out}/${n}`, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'application/octet-stream' } }).catch((e) => ({ ok: false, status: e.message, text: async () => '' }));
          if (res.ok) { parts.push(await res.json()); break; }
          await res.text().catch(() => {});
          if (tries > 5) throw new Error(`Couldn’t hand in part ${n} (${res.status})`);
          await wait(1000 * 2 ** tries);
        }
        // Give the space back. Without this it only takes more disk.
        if (n > 1) await run('fallocate', ['--punch-hole', '-o', String((n - 1) * PART), '-l', String(size), file]).catch(() => {});
      };
      let n = 2;
      for (;;) {
        const ended = over !== null;
        handle ??= await fs.open(file, 'r').catch(() => null);
        const size = handle ? (await handle.stat()).size : 0;
        now.size = size;
        if (hole) throw new Error('The stream stopped sending some of its pieces');
        const behind = size - (n - 1) * PART;
        if (!ended && behind > FULL && !paused) { ff.kill('SIGSTOP'); paused = true; }
        if (paused && behind < FULL / 2) { ff.kill('SIGCONT'); paused = false; }
        if (n * PART + SAFE <= size) { await send(n, PART); n++; continue; }
        if (!ended) { await wait(200); continue; }
        if (over !== 0 && !(part && size)) throw new Error(err.trim().split('\n').pop() || `ffmpeg stopped (${over})`);
        const made = await probe(file).catch(() => null);
        const seconds = Number(made?.format?.duration) || 0;
        if (!seconds) throw new Error(err.trim().split('\n').pop() || 'Nothing came of it');
        for (; (n - 1) * PART < size; n++) await send(n, Math.min(PART, size - (n - 1) * PART));
        await send(1, Math.min(PART, size));
        parts.sort((a, b) => a.partNumber - b.partNumber);
        return { state: 'done', parts, size, duration: seconds, audio: audio.length };
      }
    } finally {
      ff.kill('SIGKILL');
      await handle?.close().catch(() => {});
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

http.createServer((req, res) => {
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/health') return send(200, { ok: true });
  if (req.url === '/status') return send(200, now);
  if (req.url !== '/jobs' || req.method !== 'POST') return send(404, { error: 'Not found' });
  if (now.state === 'running') return send(409, { error: 'Busy with another film' });
  let text = '';
  req.on('data', (d) => { text += d; if (text.length > 20_000) req.destroy(); });
  req.on('end', () => {
    let ask;
    try { ask = JSON.parse(text); } catch { return send(400, { error: 'Expected JSON' }); }
    if (!/^https?:\/\//.test(ask?.in || '') || !/^https?:\/\//.test(ask?.out || '')) return send(400, { error: 'Say where to read and write' });
    now = { state: 'running', pct: 0 };
    job(ask).then((made) => { now = made; }, (e) => {
      console.error(e);
      now = { state: 'failed', error: e.message, final: e instanceof Hopeless };
    });
    return send(200, { ok: true });
  });
  return undefined;
}).listen(Number(process.env.PORT || 8080), () => console.log('Ready'));
