// Turns one film into an MP4 browsers play, for a copy in Sang's storage
// (worker/src/copier.js starts it, in a Cloudflare Container).
//
// The picture is copied, never made again, unless the film is to be made smaller
// (`shrink`). Every audio track is kept, in order
// and with its language; only those browsers can't play (Dolby, DTS and such)
// are made into AAC. ffmpeg reads the film over HTTP and writes the MP4 to disk,
// from where it goes up in parts as it grows: a part's space on the disk is given
// back once it's up, so the disk can be much smaller than the film. The first
// part goes last, because ffmpeg comes back to it at the end.
//
//   GET  /health
//   POST /jobs    { in, out, part, stream, shrink, picture }   `part`: the film stops partway, so make what's there
//                 `stream`: `in` is an HLS playlist (.m3u8), read from its own site piece by piece
//                 `shrink`: the most bytes the MP4 may take; picture and sound are made again to fit
//                 `picture`: with `shrink`, { height, everywhere }: as small as it goes at that height and
//                 still looking good, in AV1, or in H.264 (`everywhere`) for devices that can't play that
//   GET  /status  { state: idle | running | done | failed, pct, … }
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PART = Number(process.env.PART_MB || 16) * 1024 * 1024;
const SAFE = 1024 * 1024;               // the end of the file ffmpeg may still be writing
const INDEX = 96 * 1024 * 1024;         // more than the index of any film takes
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

// ---------- Reading a film ----------

// ffmpeg would read the film over one connection for as long as it takes, hours when
// the picture is made again, and give up when that drops. So it reads from here
// instead, and this asks for the film in short pieces, each as often as it takes.
const PIECE = 8 * 1024 * 1024;

async function piece(url, from, to) {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(60_000) });
      const bytes = Buffer.from(await res.arrayBuffer());
      if (res.status !== 206) throw new Error(`The film answered ${res.status}`);
      const size = Number(/\/(\d+)$/.exec(res.headers.get('content-range') || '')?.[1]);
      if (!size || bytes.length !== Math.min(to, size - 1) - from + 1) throw new Error('A piece of the film came short');
      return { bytes, size };
    } catch (err) {
      if (tries >= 8) throw err;
      await wait(Math.min(20_000, 500 * 2 ** tries));
    }
  }
}

async function reader(url) {
  const { size } = await piece(url, 0, 0);
  let failed = null;
  const server = http.createServer(async (req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const from = m ? Number(m[1]) : 0;
    const to = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(m ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
    let gone = false;
    const closed = new Promise((r) => { res.on('close', () => { gone = true; r(); }); });
    const get = (at) => { const p = at > to ? null : piece(url, at, Math.min(to, at + PIECE - 1)); p?.catch(() => {}); return p; };
    try {
      let next = get(from);
      for (let at = from; at <= to && !gone; at += PIECE) {
        const { bytes } = await next;
        next = get(at + PIECE);           // the one after, while ffmpeg reads this one
        if (!gone && !res.write(bytes)) await Promise.race([closed, new Promise((r) => { res.once('drain', r); })]);
      }
      res.end();
    } catch (err) {
      failed = err;
      res.destroy();
    }
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return { url: `http://127.0.0.1:${server.address().port}/film`, failed: () => failed, stop: () => { server.closeAllConnections(); server.close(); } };
}

// ---------- Making a film smaller ----------

const HDR = new Set(['smpte2084', 'arib-std-b67']);

// AV1 looks like H.264 of twice the size. Preset 8 comes out about as small as the slower ones, in a third of the time.
const EVERYWHERE = ['-c:v', 'libx264', '-preset', 'faster', '-profile:v', 'high'];
const SMALLEST = ['-c:v', 'libsvtav1', '-preset', '8'];

// Fits in 1280x720, say, or 720x1280 when it's held upright. Never made bigger.
function scaleTo(height) {
  const wide = Math.ceil((height * 16) / 18) * 2;
  return `scale=w='min(iw,if(gt(iw,ih),${wide},${height}))':h='min(ih,if(gt(iw,ih),${height},${wide}))':force_original_aspect_ratio=decrease:force_divisible_by=2`;
}

// What ffmpeg needs to fit a film in `most` bytes: H.264 no wider than 1080p (720p when
// there's little room), in the colours every screen shows, and AAC sound. With a `picture`
// it takes only what that needs, and `most` is where it stops.
function argsToFit(most, seconds, video, audio, picture) {
  if (!(seconds > 0)) throw new Hopeless('That file doesn’t say how long the film is');
  if (video.side_data_list?.some((d) => d.dv_profile === 5)) throw new Hopeless('That film’s colours (Dolby Vision) can’t be converted');
  const all = (most * 8 * 0.94) / seconds / 1000;       // kbit/s, with some left for the container
  let sound = audio.map((a) => (picture ? { rate: a.channels === 1 ? 64 : 96, channels: Math.min(2, a.channels || 2) } : a.channels > 2 ? { rate: 224, channels: 6 } : { rate: a.channels === 1 ? 64 : 128, channels: a.channels || 2 }));
  const sum = () => sound.reduce((n, a) => n + a.rate, 0);
  if (sum() > all * 0.25) sound = sound.map((a) => ({ rate: Math.min(96, a.rate), channels: Math.min(2, a.channels) }));
  const rate = Math.floor(Math.min(8000, all - sum()));
  if (rate < 100) throw new Hopeless(picture ? 'That film is about as small as it gets already' : 'That film is too long to fit in so little');
  const filters = [picture ? scaleTo(picture.height) : `scale=w='min(iw,${rate < 1500 ? 1280 : 1920})':h=-2`];
  if (HDR.has(video.color_transfer)) {
    filters.push(`zscale=tin=${video.color_transfer}:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=100`, 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
  }
  const [top, under] = String(video.avg_frame_rate).split('/').map(Number);
  const fps = top / under > 1 && top / under <= 120 ? top / under : 25;
  const how = !picture ? [...EVERYWHERE, '-b:v', `${rate}k`, '-maxrate', `${rate * 2}k`, '-bufsize', `${rate * 4}k`]
    : [...(picture.everywhere ? [...EVERYWHERE, '-crf', '23'] : [...SMALLEST, '-crf', '35']), '-maxrate', `${rate}k`, '-bufsize', `${rate * 4}k`];
  return [
    '-vf', [...filters, picture && !picture.everywhere ? 'format=yuv420p10le' : 'format=yuv420p'].join(','),
    ...how, '-g', String(Math.round(fps * 4)),
    ...sound.flatMap((a, i) => [`-c:a:${i}`, 'aac', `-b:a:${i}`, `${a.rate}k`, `-ac:a:${i}`, String(a.channels)]),
  ];
}

async function job({ in: asked, out, part, stream, shrink, picture }) {
  const dir = await fs.mkdtemp(path.join(process.env.WORK_DIR || os.tmpdir(), 'film-'));
  const file = path.join(dir, 'film.mp4');
  let film = null;
  try {
    if (stream) await checkStream(asked);
    // One that stopped partway has a hole in it, which only ffmpeg knows how to step over.
    if (!stream && !part) film = await reader(asked);
    const source = film?.url || asked;
    const reading = stream ? await argsForStream() : [];
    const about = await probe(source, stream ? reading : []);
    if (stream) about.streams = bestOf(about);
    const video = about.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const audio = about.streams.filter((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'unknown');
    if (!video) throw new Hopeless('There’s no picture in that file');
    if (!shrink && !PLAY_VIDEO.has(video.codec_name)) throw new Hopeless(`Browsers can’t play this film’s picture (${video.codec_name})`);
    const length = Number(about.format.duration) || 0;
    const format = about.format.format_name || '';
    // An MP4 or WebM whose sound plays already needs nothing.
    if (!part && !stream && !shrink && /mp4|webm/.test(format) && audio.every((a) => PLAY_AUDIO.has(a.codec_name) || (format.includes('webm') && a.codec_name === 'vorbis'))
      && (format.includes('mp4') || ['vp9', 'av1'].includes(video.codec_name))) {
      return { state: 'done', fine: true, duration: length };
    }
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', stream ? 'warning' : 'error', '-y', '-fflags', '+genpts',
      ...reading,
      '-i', source, '-map', `0:${video.index}`, ...audio.flatMap((a) => ['-map', `0:${a.index}`]),
      ...(shrink ? argsToFit(shrink, length, video, audio, picture) : [
        '-c', 'copy', ...(video.codec_name === 'hevc' ? ['-tag:v', 'hvc1'] : []),
        ...audio.flatMap((a, i) => (PLAY_AUDIO.has(a.codec_name) ? [] : [
          `-c:a:${i}`, 'aac', `-aac_coder:a:${i}`, 'fast', `-b:a:${i}`, a.channels > 2 ? '384k' : '192k', ...(a.channels > 6 ? [`-ac:a:${i}`, '6'] : []),
        ])),
      ]),
      '-map_metadata', '0', '-map_chapters', '-1', '-sn', '-dn', '-max_muxing_queue_size', '4096', '-strict', '-2',
      '-progress', 'pipe:1', '-f', 'mp4', file,
    ];
    const ff = spawn('nice', ['-n', '10', 'ffmpeg', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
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
        // Give the space back, a few parts later: the film's index is written at the end, many
        // MB of it for a long film, and has to be there still when the film is checked.
        const old = n - Math.ceil(INDEX / PART);
        if (old > 1) await run('fallocate', ['--punch-hole', '-o', String((old - 1) * PART), '-l', String(PART), file]).catch(() => {});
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
        if (film?.failed()) throw film.failed();
        if (over !== 0 && !(part && size)) throw new Error(err.trim().split('\n').pop() || `ffmpeg stopped (${over})`);
        const made = await probe(file).catch(() => null);
        const seconds = Number(made?.format?.duration) || 0;
        if (!seconds) throw new Error(err.trim().split('\n').pop() || 'Nothing came of it');
        // The film as it was goes once this one is made, so it has to be all there.
        if (shrink && seconds < length - Math.max(5, length * 0.005)) throw new Error('Some of the film was missing');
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
    film?.stop();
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
