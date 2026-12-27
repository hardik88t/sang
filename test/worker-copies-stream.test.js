// Streams in pieces (HLS), saved as one MP4 (see worker-copies.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, makeStream, pause, probe, skip } from './copies-kit.js';

let s, asha, ben, cara, serve, save, ready, room, count;

before(async () => {
  if (skip.skip) return;
  s = await sang();
  ({ serve, save, ready, room, count } = s);
  asha = await s.user('asha');
  ben = await s.user('ben');
  cara = await s.user('cara');
});
after(async () => { if (s) await s.stop(); });

test('a stream in pieces is saved only when someone asks, as one MP4 of its best picture', skip, async () => {
  const pieces = makeStream();
  const put = (at, change = (n, b) => b) => { for (const [n, b] of Object.entries(pieces)) { const now = change(n, b); if (now) s.films[`${at}/${n}`] = { bytes: Buffer.from(now), type: n.endsWith('m3u8') ? 'application/vnd.apple.mpegurl' : 'image/jpeg' }; } };
  const master = (at) => serve(`${at}/all.m3u8`, Buffer.from('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=160x90\nsmall/list.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=300000,RESOLUTION=320x180\nbig/list.m3u8\n'), { type: 'application/vnd.apple.mpegurl' });
  put('hls');
  const url = master('hls');
  room('stream');
  const [a, b] = [asha, ben].map((u) => s.enter('stream', u));
  const was = count();
  await a.say({ type: 'link', url });
  const { movie } = a.state();
  assert.equal(a.state().media.kind, 'hls');
  // One device's trouble doesn't save it, and nor does watching it.
  await b.say({ type: 'cant-play', movie });
  assert.equal((await s.json(ben, 'POST', '/api/copies', { link: url, why: 'unplayable' })).status, 400);
  await pause(300);
  assert.equal(count(), was);
  await b.say({ type: 'save-copy', movie });
  await s.until(() => a.state().media.copy?.state === 'ready');
  assert.equal(a.state().media.kind, 'direct');
  assert.match(b.state().media.src, /^\/copies\//);
  const row = s.row(a.state().media.copy.id);
  const bytes = s.env.FILMS.files.get(row.file).bytes;
  const made = probe(bytes);
  assert.deepEqual(made.streams.map((x) => [x.codec_name, x.height]), [['h264', 180], ['aac', undefined]]);
  assert.ok(Math.abs(Number(made.format.duration) - 20) < 1);
  assert.equal(row.space, bytes.length);
  // It plays solo from the copy too, once the site is gone.
  for (const n of Object.keys(s.films)) if (n.startsWith('hls/')) delete s.films[n];
  assert.equal((await s.json(cara, 'POST', '/api/play', { link: url })).body.media.src, a.state().media.src);

  const fails = async (at, said) => {
    const { id } = await save(asha, master(at));
    const row2 = await ready(id, 'failed');
    assert.match(row2.error, said);
    assert.equal([...s.env.FILMS.files.keys()].filter((k) => k.includes(id)).length, 0);
  };
  put('live', (n, x) => (n.endsWith('m3u8') ? String(x).replace('#EXT-X-ENDLIST', '') : x));
  await fails('live', /live stream/);
  put('locked', (n, x) => (n.endsWith('m3u8') ? String(x).replace('#EXTINF', '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x",KEYFORMAT="com.apple.streamingkeydelivery"\n#EXTINF') : x));
  await fails('locked', /locked/);
  put('holes', (n, x) => (n === 'big/p2.jpg' ? null : x));
  await fails('holes', /stopped sending/);
  assert.equal(s.env.FILMS.uploads.size, 0);
});
