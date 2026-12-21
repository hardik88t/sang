import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-links-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
const REFERER = 'https://site.example/';
const VIDEO = Buffer.from('abcdefghij'.repeat(1000));
let host, hostUrl, proc;

// A stand-in for a CloudStream source: some paths want a Referer.
function fakeHost(req, res) {
  const u = new URL(req.url, 'http://x');
  const needsRef = u.pathname.startsWith('/ref/') || u.pathname.startsWith('/hls/');
  if (needsRef && req.headers.referer !== REFERER) { res.writeHead(403); return res.end('no'); }
  const p = u.pathname.replace(/^\/(ref|open)/, '');
  if (p === '/movie.mp4') {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (!m) { res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': VIDEO.length }); return res.end(VIDEO); }
    const start = +m[1], end = m[2] ? +m[2] : VIDEO.length - 1;
    res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${VIDEO.length}`, 'Content-Length': end - start + 1 });
    return res.end(VIDEO.subarray(start, end + 1));
  }
  if (u.pathname === '/hls/master.m3u8') {
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
    return res.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000\nlow/index.m3u8\n');
  }
  if (u.pathname === '/hls/low/index.m3u8') {
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
    return res.end('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="../key.bin"\n#EXTINF:4,\nseg0.ts\n#EXT-X-ENDLIST\n');
  }
  if (u.pathname === '/hls/key.bin') { res.writeHead(200); return res.end('KEY'); }
  if (u.pathname === '/hls/low/seg0.ts') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end('SEGMENT'); }
  if (u.pathname === '/page') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><p>player'); }
  res.writeHead(404); res.end();
}

before(async () => {
  host = http.createServer(fakeHost);
  await new Promise((r) => host.listen(0, '127.0.0.1', r));
  hostUrl = `http://127.0.0.1:${host.address().port}`;
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, SANG_ALLOW_LOCAL_LINKS: '1', PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sang-')), MOVIES_DIR: dir, XDG_STATE_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'wp-state-')), SANG_SETTINGS_FILE: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wp-conf-')), 'settings.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
});

after(() => {
  proc.kill();
  host.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function client(name) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`);
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  await new Promise((r) => ws.once('open', r));
  const c = {
    send: (m) => ws.send(JSON.stringify(m)),
    next: (pred, ms = 5000) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timed out')), ms);
      waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    }),
    close: () => ws.close(),
  };
  c.send({ type: 'hello', name });
  await c.next((m) => m.type === 'welcome');
  return c;
}

const result = (c) => c.next((m) => m.type === 'link-status' && !m.pending);

test('a link that needs a Referer is refused without one, with advice', async () => {
  const a = await client('A');
  a.send({ type: 'link', url: `${hostUrl}/ref/movie.mp4` });
  const r = await result(a);
  assert.equal(r.ok, false);
  assert.match(r.text, /403.*Referer/s);
  a.close();
});

test('expired links and web pages give a clear reason', async () => {
  const a = await client('A');
  a.send({ type: 'link', url: `${hostUrl}/open/gone.mp4` });
  assert.match((await result(a)).text, /expired/);
  a.send({ type: 'link', url: `${hostUrl}/page` });
  assert.match((await result(a)).text, /web page/);
  a.send({ type: 'link', url: 'not a link' });
  assert.match((await result(a)).text, /doesn't contain a web link/);
  a.close();
});

test('an mp4 link with a Referer plays for both, and seeking works through the proxy', async () => {
  const a = await client('A');
  const b = await client('B');
  // Shared text as CloudStream might send it, with the header added in the box.
  const seen = b.next((m) => m.type === 'state' && m.media?.title === 'Show S1E3');
  a.send({ type: 'link', url: `Episode 3\n${hostUrl}/ref/movie.mp4`, title: 'Show S1E3', headers: `Referer: ${REFERER}\nX-Evil: no` });
  assert.equal((await result(a)).ok, true);
  const s = await seen;
  assert.equal(s.media.kind, 'file');
  assert.match(s.movie, /^link:/);

  const part = await fetch(base + s.media.src, { headers: { Range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 10-19/${VIDEO.length}`);
  assert.equal(await part.text(), 'abcdefghij');

  // Picking it again from the list works too.
  b.send({ type: 'select', movie: s.movie });
  await a.next((m) => m.type === 'state' && m.movie === s.movie && m.pos === 0);
  a.close(); b.close();
});

test('Kodi-style link|Referer=… works', async () => {
  const a = await client('A');
  a.send({ type: 'link', url: `${hostUrl}/ref/movie.mp4|Referer=${encodeURIComponent(REFERER)}` });
  assert.equal((await result(a)).ok, true);
  a.close();
});

test('HLS playlists are rewritten so segments and keys come through the proxy', async () => {
  const a = await client('A');
  const stateP = a.next((m) => m.type === 'state' && m.media?.kind === 'hls');
  const resultP = result(a);
  a.send({ type: 'link', url: `${hostUrl}/hls/master.m3u8`, headers: `Referer: ${REFERER}` });
  assert.equal((await resultP).ok, true);
  const s = await stateP;

  const master = await (await fetch(base + s.media.src)).text();
  const variant = master.split('\n').find((l) => l.startsWith('/link/'));
  assert.ok(variant, master);
  const media = await (await fetch(base + variant)).text();
  const key = /URI="([^"]+)"/.exec(media)[1];
  const seg = media.split('\n').find((l) => l.startsWith('/link/'));
  assert.equal(await (await fetch(base + key)).text(), 'KEY');
  assert.equal(await (await fetch(base + seg)).text(), 'SEGMENT');

  // The proxy only fetches hosts this video led to.
  const id = s.movie.slice(5);
  const evil = await fetch(`${base}/link/${id}/r?u=${encodeURIComponent('http://169.254.169.254/latest/meta-data')}`);
  assert.equal(evil.status, 403);
  a.close();
});

test('the share target hands shared text to the page', async () => {
  const res = await fetch(`${base}/share?title=Ep&text=${encodeURIComponent('Watch https://x.example/v.m3u8')}`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  const loc = new URL(res.headers.get('location'), base);
  const shared = new URLSearchParams(loc.searchParams.get('share'));
  assert.equal(shared.get('title'), 'Ep');
  assert.match(shared.get('text'), /v\.m3u8/);
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  assert.equal(manifest.share_target.action, '/share');
  assert.equal((await fetch(`${base}/vendor/hls.min.js`)).status, 200);
});
