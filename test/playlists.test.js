// Playlists and Continue watching on the PC's Sang: Play all's message to a
// room, and taking a film off the list while a room still plays it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `sang-${n}-`));
const dir = tmp('films');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
for (const f of ['One.mp4', 'Two.mp4']) fs.writeFileSync(path.join(dir, f), 'x'.repeat(1000));
let proc;
before(async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: tmp('made'), MOVIES_DIR: dir, XDG_STATE_HOME: tmp('state'), SANG_SETTINGS_FILE: path.join(tmp('conf'), 'settings.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => proc.stdout.once('data', r));
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const recent = async () => (await (await fetch(`${base}/api/movies`)).json()).recent.map((r) => r.movie);
async function join(name) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`);
  const got = [];
  const waiters = new Set();
  ws.on('message', (d) => { got.push(JSON.parse(d)); for (const w of waiters) w(); });
  await new Promise((r) => ws.once('open', r));
  const until = (pred) => new Promise((resolve, reject) => {
    const t = setTimeout(() => { waiters.delete(look); reject(new Error('timed out')); }, 3000);
    const look = () => { const m = got.findLast(pred); if (m) { clearTimeout(t); waiters.delete(look); resolve(m); } };
    waiters.add(look);
    look();
  });
  const send = (m) => ws.send(JSON.stringify(m));
  send({ type: 'hello', name });
  await until((m) => m.type === 'welcome');
  return { got, until, send, close: () => ws.close(1001) };
}

test('the page’s addresses all open it', async () => {
  for (const p of ['/library', '/libraries', '/playlist/films']) assert.equal((await fetch(base + p)).status, 200, p);
});

test('Play all puts a playlist’s videos ahead of what’s waiting, in order, with one line in the chat', async () => {
  const c = await join('Asha');
  c.send({ type: 'queue-add', movie: 'Two.mp4', title: 'Waiting' });
  await c.until((m) => m.type === 'state' && m.queue?.length === 1);
  c.send({ type: 'queue-list', name: 'Mix', items: [{ movie: 'yt:abcdefghij1', title: 'A' }, { title: 'nothing to play' }, 'odd', { url: 'https://x.example/b.mp4', title: 'B' }] });
  const st = await c.until((m) => m.type === 'state' && m.queue?.length === 3);
  assert.deepEqual(st.queue.map((x) => [x.title, x.movie, x.url, x.addedBy]), [
    ['A', 'yt:abcdefghij1', null, 'Asha'], ['B', null, 'https://x.example/b.mp4', 'Asha'], ['Waiting', 'Two.mp4', null, 'Asha'],
  ]);
  assert.equal(new Set(st.queue.map((x) => x.id)).size, 3);
  await c.until((m) => m.type === 'chat' && /Asha added 2 videos from Mix to the queue/.test(m.text));
  // Never past the queue's 50, and what was waiting stays.
  c.send({ type: 'queue-list', name: 'Long', items: Array.from({ length: 80 }, (_, i) => ({ movie: 'One.mp4', title: `L${i}` })) });
  const full = await c.until((m) => m.type === 'state' && m.queue?.length === 50);
  assert.equal(full.queue.at(-1).title, 'Waiting');
  c.send({ type: 'queue-list', items: [{ movie: 'One.mp4' }] });
  await c.until((m) => m.type === 'error' && /full/.test(m.text));
  c.send({ type: 'queue-clear' });
  c.close();
});

test('a playlist started in a room takes the queue over, and a single video goes to its end', async () => {
  const c = await join('Meera');
  const titles = async (n) => (await c.until((m) => m.type === 'state' && m.queue?.length === n)).queue.map((x) => x.title);
  c.send({ type: 'queue-add', movie: 'Two.mp4', title: 'Old' });
  await titles(1);
  c.send({ type: 'queue-list', name: 'Mix', replace: true, items: [{ movie: 'One.mp4', title: 'A' }, { movie: 'Two.mp4', title: 'B' }] });
  assert.deepEqual(await titles(2), ['A', 'B']);
  c.send({ type: 'queue-add', movie: 'One.mp4', title: 'Last' });
  assert.deepEqual(await titles(3), ['A', 'B', 'Last']);
  // Only a real `true` replaces, a full queue is no obstacle to it, and it still stops at 50.
  c.send({ type: 'queue-list', name: 'Long', replace: 'yes', items: Array.from({ length: 80 }, (_, i) => ({ movie: 'One.mp4', title: `L${i}` })) });
  assert.equal((await titles(50)).at(-1), 'Last');
  c.send({ type: 'queue-list', name: 'Long', replace: true, items: Array.from({ length: 80 }, (_, i) => ({ movie: 'One.mp4', title: `N${i}` })) });
  await c.until((m) => m.type === 'state' && m.queue?.length === 50 && m.queue.at(-1).title === 'N49');
  // Nothing playable in it: the queue stays as it was.
  c.send({ type: 'queue-list', name: 'Empty', replace: true, items: [{ title: 'nothing' }] });
  c.send({ type: 'queue-remove', id: (await c.until((m) => m.type === 'state')).queue[0].id });
  assert.equal((await titles(49))[0], 'N1');
  c.send({ type: 'queue-clear' });
  c.close();
});

test('a playlist opened at episode 3 is kept whole, so the earlier ones can be shown', async () => {
  const c = await join('Dev');
  const all = ['e1', 'e2', 'e3', 'e4'].map((t, i) => ({ movie: i % 2 ? 'Two.mp4' : 'One.mp4', title: t }));
  c.send({ type: 'queue-list', name: 'Show', replace: true, items: [all[3]], list: all });
  const st = await c.until((m) => m.type === 'state' && m.queue?.length === 1);
  assert.deepEqual(st.list.map((x) => x.title), ['e1', 'e2', 'e3', 'e4']);
  // Going back to the first: nothing is left to queue, and the playlist stays.
  c.send({ type: 'queue-list', name: 'Show', replace: true, items: [], list: all });
  assert.equal((await c.until((m) => m.type === 'state' && m.queue?.length === 0 && m.list?.length === 4)).list.length, 4);
  // A queue replaced without a playlist forgets it; clearing does too.
  c.send({ type: 'queue-list', name: 'Mix', replace: true, items: [all[0]] });
  await c.until((m) => m.type === 'state' && m.queue?.length === 1 && m.queue[0].title === 'e1' && !m.list);
  c.send({ type: 'queue-list', name: 'Show', replace: true, items: [all[3]], list: all });
  await c.until((m) => m.type === 'state' && m.list?.length === 4);
  c.send({ type: 'queue-clear' });
  await c.until((m) => m.type === 'state' && m.queue?.length === 0 && !m.list);
  c.close();
});

test('a film that is watched stays in the list when the queue moves on', async () => {
  const c = await join('Dev');
  c.send({ type: 'queue-clear' });
  c.send({ type: 'select', movie: 'One.mp4', play: true });
  await c.until((m) => m.type === 'state' && m.movie === 'One.mp4');
  c.send({ type: 'queue-list', name: 'Two', items: [{ movie: 'Two.mp4', title: 'second' }] });
  const q = await c.until((m) => m.type === 'state' && m.queue?.length === 1);
  c.send({ type: 'queue-play-next', after: 'One.mp4', id: q.queue[0].id });
  const st = await c.until((m) => m.type === 'state' && m.movie === 'Two.mp4' && m.queue?.length === 0);
  assert.deepEqual(st.list.map((x) => x.movie), ['One.mp4', 'Two.mp4']);
  c.send({ type: 'queue-clear' });
  c.close();
});

test('a film taken off Continue watching stays off while a room goes on playing it, until it’s watched again', async () => {
  assert.equal((await post('/api/progress/forget', {})).status, 400);
  await post('/api/progress', { movie: 'Two.mp4', pos: 40 });
  const c = await join('Ben');
  c.send({ type: 'select', movie: 'One.mp4', play: true });
  await c.until((m) => m.type === 'state' && m.movie === 'One.mp4');
  await post('/api/progress', { movie: 'One.mp4', pos: 50 });
  assert.deepEqual(await recent(), ['One.mp4', 'Two.mp4']);
  assert.equal((await post('/api/progress/forget', { movie: 'One.mp4' })).status, 200);
  await c.until((m) => m.type === 'recent' && m.recent.length === 1);
  // The room keeps its own place as it plays and pauses: that mustn't bring it back.
  c.send({ type: 'seek', pos: 60 });
  c.send({ type: 'pause', pos: 61 });
  await c.until((m) => m.type === 'state' && !m.playing && m.pos >= 60);
  assert.deepEqual(await recent(), ['Two.mp4']);
  // Undo (its old time) and watching it again both do.
  await post('/api/progress', { movie: 'One.mp4', pos: 50, at: 1000 });
  assert.deepEqual(await recent(), ['Two.mp4', 'One.mp4']);
  await post('/api/progress', { movie: 'One.mp4', pos: 70 });
  assert.deepEqual(await recent(), ['One.mp4', 'Two.mp4']);
  c.close();
});
