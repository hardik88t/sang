#!/usr/bin/env node
// A Sang with made-up films, for screenshots and trying the pages: nothing of
// yours in it. It makes a small library of generated test videos (the names
// are the open-source Blender films' and a made-up show), keeps its state in
// a folder of its own, and runs the server on http://localhost:8095.
//
//   node docs/demo.js [folder]        (default: a "sang-demo" folder in the temp dir)
//
// Two libraries are made (Films, and a show in a folder of its own) and two
// rooms, so the home page and a room have something to show. Ctrl-C stops it.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'sang-demo'));
const films = path.join(root, 'films');
const shows = path.join(root, 'shows');
const PORT = Number(process.env.PORT) || 8095;
const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// [file (in films/, or shows/ for "shows/…"), lavfi source, seconds]
const LIBRARY = [
  ['Big Buck Bunny (2008).mp4', 'mandelbrot=size=640x360:rate=1', 596],
  ['Sintel (2010).mp4', 'testsrc2=size=640x360:rate=1', 888],
  ['Tears of Steel (2012).mp4', 'smptehdbars=size=640x360:rate=1', 734],
  ['Elephants Dream (2006).mp4', 'life=size=640x360:rate=1:mold=10:ratio=0.3:death_color=#203040:life_color=#ff7a59', 654],
  ['Cosmos Laundromat (2015).mp4', 'cellauto=size=640x360:rate=1:rule=110', 730],
  ['Spring (2019).mp4', 'rgbtestsrc=size=640x360:rate=1', 464],
  ['shows/Planet Tour/Planet Tour S01E01 Mercury.mp4', 'mandelbrot=size=640x360:rate=1:start_scale=0.5', 1320],
  ['shows/Planet Tour/Planet Tour S01E02 Venus.mp4', 'testsrc=size=640x360:rate=1', 1290],
  ['shows/Planet Tour/Planet Tour S01E03 Earth.mp4', 'pal100bars=size=640x360:rate=1', 1405],
  ['shows/Planet Tour/Planet Tour S01E04 Mars.mp4', 'yuvtestsrc=size=640x360:rate=1', 1350],
];

fs.mkdirSync(films, { recursive: true });
for (const [file, src, seconds] of LIBRARY) {
  const out = file.startsWith('shows/') ? path.join(root, file) : path.join(films, file);
  if (fs.existsSync(out)) continue;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  console.log('making', file);
  // Short and tiny (a still-ish clip), but its length says `seconds`.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${src}`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-t', String(seconds), '-vf', 'fps=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40', '-tune', 'stillimage', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '16k', '-movflags', '+faststart', out]);
}

const state = path.join(root, 'state');
fs.mkdirSync(state, { recursive: true });
const server = spawn(process.execPath, [path.join(app, 'server.js')], {
  stdio: 'inherit',
  env: {
    PATH: process.env.PATH, HOME: process.env.HOME,
    PORT: String(PORT), HOST: '127.0.0.1',
    MOVIES_DIR: films, SANG_DIR: path.join(root, 'converted'),
    XDG_STATE_HOME: state, SANG_SETTINGS_FILE: path.join(root, 'settings.json'),
  },
});
process.on('SIGINT', () => server.kill('SIGINT'));
server.on('exit', (code) => process.exit(code ?? 0));

// Two rooms, one watching a film.
const api = (p, body) => fetch(`http://localhost:${PORT}${p}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then((r) => r.json());
for (let i = 0; i < 50; i++) {
  await new Promise((r) => setTimeout(r, 200));
  try { await api('/api/rooms'); break; } catch { /* not up yet */ }
}
// The show's folder as a library of its own (this PC may add folders).
const { libraries } = await api('/api/libraries');
if (!libraries.some((l) => l.name === 'Shows')) await api('/api/libraries', { name: 'Shows', sources: [{ path: shows }] });
const { rooms } = await api('/api/rooms');
if (!rooms.some((r) => r.name === 'Friday night')) await api('/api/rooms', { name: 'Friday night' });
if (!rooms.some((r) => r.name === 'Kids')) await api('/api/rooms', { name: 'Kids' });
console.log(`Sang demo: http://localhost:${PORT}`);
