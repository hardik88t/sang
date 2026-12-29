// A room for the browser tests: the real rules of packages/sync behind a real
// WebSocket, and films made on the spot. The network can be made slow, cut off,
// or stop answering, for one device at a time.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer as createVite } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { createPlayback } from '../../sync/src/playback';
import { readToRoom } from '../../sync/src/read';
import type { ToDevice } from '../../sync/src/types';

const DIR = path.join(os.tmpdir(), 'sang-player-films');
const HOLD_MS = 30_000;

/** A film with a picture and a tone, made once. */
function make(name: string, args: string[]) {
  const file = path.join(DIR, name);
  mkdirSync(DIR, { recursive: true });
  if (!existsSync(file)) execFileSync('ffmpeg', ['-y', ...args, file], { stdio: 'ignore' });
  return file;
}
const picture = (secs: number) => ['-f', 'lavfi', '-i', `testsrc=duration=${secs}:size=640x360:rate=24`, '-f', 'lavfi', '-i', `sine=duration=${secs}`];
const CODE = ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
export function makeFilms() {
  make('one.mp4', [...picture(120), ...CODE, '-movflags', '+faststart']);
  make('two.mp4', [...picture(12), ...CODE, '-movflags', '+faststart']);
  writeFileSync(path.join(DIR, 'broken.mp4'), 'This is not a film. '.repeat(500));
  make('sounds.mp4', ['-f', 'lavfi', '-i', 'testsrc=duration=60:size=320x180:rate=24', '-f', 'lavfi', '-i', 'sine=duration=60:frequency=300', '-f', 'lavfi', '-i', 'sine=duration=60:frequency=900',
    '-map', '0', '-map', '1', '-map', '2', ...CODE, '-metadata:s:a:0', 'language=hin', '-metadata:s:a:1', 'language=eng', '-movflags', '+faststart']);
  if (!existsSync(path.join(DIR, 'stream.m3u8'))) make('stream.m3u8', [...picture(60), ...CODE, '-hls_time', '4', '-hls_playlist_type', 'vod', '-hls_segment_filename', path.join(DIR, 'part%d.ts')]);
}
const TYPES: Record<string, string> = { mp4: 'video/mp4', m3u8: 'application/x-mpegurl', ts: 'video/mp2t' };

export interface Trouble {
  /** Films don't answer for this device. */
  silent?: boolean;
  /** Films come this slowly, in bytes per ms. */
  slow?: number;
  /** Films answer with this. */
  status?: number;
  /** Messages take so long, each way. */
  lag?: number;
}

export async function startRoom() {
  makeFilms();
  const room = createPlayback();
  const sockets = new Map<string, WebSocket>();
  const holds = new Map<string, NodeJS.Timeout>();
  const trouble = new Map<string, Trouble>();
  const asked: Array<{ who: string; file: string; range: string | undefined }> = [];
  let timer: NodeJS.Timeout | null = null;

  const send = (id: string, msg: ToDevice) => {
    const ws = sockets.get(id);
    setTimeout(() => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); }, trouble.get(id)?.lag ?? 0);
  };
  function run(effects: ReturnType<typeof room.wake>) {
    for (const e of effects) {
      if (e.do === 'send') for (const id of e.to === 'all' ? sockets.keys() : [e.to]) send(id, e.msg);
      if (e.do === 'open') setTimeout(() => run(room.opened(e.id, { ...e.item, length: null }, Date.now())), 100);
    }
    if (timer) clearTimeout(timer);
    const at = room.nextWake(Date.now());
    timer = at === null ? null : setTimeout(() => run(room.wake(Date.now())), Math.max(0, at - Date.now()));
  }

  const vite = await createVite({ configFile: false, root: import.meta.dirname, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, fs: { strict: false } }, appType: 'spa' });

  function film(req: IncomingMessage, res: ServerResponse, url: URL) {
    const who = url.searchParams.get('who') ?? '';
    const file = path.basename(url.pathname);
    const t = trouble.get(who) ?? {};
    asked.push({ who, file, range: req.headers.range });
    if (t.status) { res.writeHead(t.status).end(); return; }
    const at = path.join(DIR, file);
    if (!existsSync(at)) { res.writeHead(404).end(); return; }
    const size = statSync(at).size;
    const [, a, b] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '') ?? [];
    const from = Number(a ?? 0);
    const to = b ? Number(b) : size - 1;
    if (t.silent) return;                               // the connection is open and nothing comes
    res.writeHead(a ? 206 : 200, {
      'content-type': TYPES[file.split('.').pop()!] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': to - from + 1, 'cache-control': 'no-store',
      ...(a ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}),
    });
    const body = createReadStream(at, { start: from, end: to, highWaterMark: 32 * 1024 });
    body.on('data', () => {
      const { slow, silent } = trouble.get(who) ?? {};
      if (!slow && !silent) return;
      body.pause();
      if (slow) setTimeout(() => body.resume(), 32_768 / slow);
    });
    body.pipe(res);
    res.on('close', () => body.destroy());
  }

  const http = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname.startsWith('/film/')) film(req, res, url);
    else vite.middlewares(req, res);
  });
  const wss = new WebSocketServer({ server: http, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const id = new URL(req.url!, 'http://x').searchParams.get('who')!;
    sockets.get(id)?.terminate();
    sockets.set(id, ws);
    clearTimeout(holds.get(id));
    run(room.join({ id, name: id, person: id, plays: true }, Date.now()));
    for (const m of room.hello(Date.now())) send(id, m);
    ws.on('message', (data) => {
      const msg = readToRoom(JSON.parse(String(data)));
      if (msg) setTimeout(() => run(room.message(id, msg, Date.now())), trouble.get(id)?.lag ?? 0);
    });
    ws.on('close', () => {
      if (sockets.get(id) !== ws) return;
      sockets.delete(id);
      run(room.away(id, Date.now()));
      holds.set(id, setTimeout(() => run(room.gone(id, Date.now())), HOLD_MS));
    });
  });
  await new Promise<void>((ok) => { http.listen(0, '127.0.0.1', ok); });
  const { port } = http.address() as { port: number };
  return {
    base: `http://127.0.0.1:${port}`, asked,
    view: () => room.view(Date.now()),
    trouble(who: string, t: Trouble) { trouble.set(who, t); },
    /** Cuts this device off. It comes back when `back()` lets it. */
    cut(who: string) { sockets.get(who)?.terminate(); },
    async stop() {
      if (timer) clearTimeout(timer);
      for (const h of holds.values()) clearTimeout(h);
      for (const ws of sockets.values()) ws.terminate();
      wss.close();
      http.closeAllConnections();
      http.close();
      await vite.close();
    },
  };
}
export type Room = Awaited<ReturnType<typeof startRoom>>;
