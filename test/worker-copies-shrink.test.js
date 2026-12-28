// Finished copies the admin makes smaller (see worker-copies.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, makeFilms, another, probe, skip, FILM_S } from './copies-kit.js';

let s, film, admin, asha, serve, save, ready;

before(async () => {
  if (skip.skip) return;
  s = await sang();
  ({ serve, save, ready } = s);
  film = makeFilms();
  admin = await s.user('boss');
  asha = await s.user('asha');
});
after(async () => { if (s) await s.stop(); });

const SMALL = 1.05e6;

test('the admin makes a finished film smaller: it plays meanwhile, keeps every language, and the big file goes', skip, async () => {
  const url = serve('big.mkv', another(film['film.mkv']), { type: 'application/octet-stream' });
  const { id } = await save(asha, url);
  const was = await ready(id);
  await s.until(() => [...s.env.FILMS.files.keys()].filter((k) => k.includes(id)).length === 1);
  const shrink = (who, to) => s.json(who, 'POST', `/api/admin/storage/${id}/shrink`, { to });
  assert.equal((await shrink(asha, 2)).status, 403);
  assert.equal((await shrink(admin, 5)).status, 400);
  assert.match((await shrink(admin, 2)).body.error, /under 2 GB already/);

  // The test film is small, so it only says it's 14 GB, and fitting it in 2 GB is asked of the Copier as 1 MB.
  const job = { from: { key: was.file, size: was.file_size }, most: SMALL };
  const o = s.env.COPIER.all.get(id).it;
  const real = o.fetch.bind(o);
  o.fetch = (req) => (new URL(req.url).pathname === '/shrink' ? real(new Request(req.url, { method: 'POST', body: JSON.stringify(job) })) : real(req));
  s.db.prepare('UPDATE copies SET file_size = 14e9 WHERE id = ?').run(id);
  const started = await shrink(admin, 2);
  assert.equal(started.status, 200);
  assert.equal(started.body.copies.find((c) => c.id === id).shrinking, 0);
  assert.match((await shrink(admin, 3)).body.error, /already/);
  assert.equal((await s.call(asha, 'GET', `/copies/${id}/${was.key}/${was.file.split('/').pop()}`)).status, 200, 'it plays while that goes on');

  const row = await s.until(() => { const r = s.row(id); return r.file !== was.file && r; });
  assert.deepEqual([row.state, row.shrinking, row.note, row.expires_at, row.job], ['ready', null, null, was.expires_at, null]);
  const { bytes } = s.env.FILMS.files.get(row.file);
  assert.ok(bytes.length < SMALL && bytes.length < was.file_size, `${bytes.length} of ${was.file_size}`);
  assert.deepEqual([row.file_size, row.space], [bytes.length, bytes.length]);
  const made = probe(bytes);
  assert.deepEqual(made.streams.map((x) => [x.codec_name, x.tags.language]), [['h264', 'und'], ['aac', 'hin'], ['aac', 'eng']]);
  assert.ok(Math.abs(Number(made.format.duration) - FILM_S) < 2);

  // The old file waits for whoever is watching it, and a clean up leaves it to them too.
  await new Promise((r) => { setTimeout(r, 500); });
  assert.ok(s.env.FILMS.files.has(was.file));
  s.env.FILMS.files.get(was.file).at = new Date(0);
  await s.json(admin, 'POST', '/api/admin/storage/tidy', {});
  assert.ok(s.env.FILMS.files.has(was.file));
  s.db.prepare('UPDATE copies SET used_at = 0 WHERE id = ?').run(id);
  await o.alarm();
  assert.equal(s.env.FILMS.files.has(was.file), false);
  assert.ok(s.env.FILMS.files.has(row.file));
});

test('making a film smaller that’s stopped, or doesn’t work, leaves it as it was', skip, async () => {
  const url = serve('stay.mkv', another(film['film.mkv']), { type: 'application/octet-stream' });
  const { id } = await save(asha, url);
  const was = await ready(id);
  const start = async (most) => {
    s.db.prepare('UPDATE copies SET shrinking = 0 WHERE id = ?').run(id);
    return s.env.COPIER.get(id).fetch(new Request('https://copier/shrink', { method: 'POST', body: JSON.stringify({ from: { key: was.file, size: was.file_size }, most }) }));
  };
  const over = () => s.until(() => { const r = s.row(id); return r.shrinking === null && r; });
  await start(1e5);                                   // 30 seconds in 0.1 MB
  let row = await over();
  assert.match(row.note, /too long to fit/);
  assert.deepEqual([row.file, row.state], [was.file, 'ready']);
  assert.match((await s.json(admin, 'GET', '/api/admin/storage')).body.copies.find((c) => c.id === id).error, /too long/);

  await start(SMALL);
  assert.equal((await s.json(admin, 'POST', `/api/admin/storage/${id}/shrink`, { to: 0 })).status, 200);
  row = await over();
  assert.deepEqual([row.file, row.state, row.note, row.job], [was.file, 'ready', null, null]);
  assert.ok(s.env.FILMS.files.has(was.file));
  assert.equal(s.env.FILMS.uploads.size, 0);
  await s.newConverter();
});

test('a smaller second copy: the big one stays, and the new one is the admin’s and plays from their Library', skip, async () => {
  const url = serve('both.mkv', another(film['film.mkv']), { type: 'application/octet-stream' });
  const { id } = await save(asha, url);
  const was = await ready(id);
  s.db.prepare('UPDATE copies SET file_size = 14e9 WHERE id = ?').run(id);
  // As above: the test film is small, and is told so.
  const { get } = s.env.COPIER;
  s.env.COPIER.get = (name) => ({ fetch: async (req) => {
    const body = await req.json();
    return get(name).fetch(new Request(req.url, { method: 'POST', body: JSON.stringify(req.url.endsWith('/smaller') ? { ...body, from: { key: was.file, size: was.file_size }, most: SMALL } : body) }));
  } });
  const both = (who) => s.json(who, 'POST', `/api/admin/storage/${id}/shrink`, { to: 2, keep: true });
  assert.equal((await both(asha)).status, 403);
  assert.match((await both(admin)).body.error, /private film/);
  s.db.prepare("UPDATE media SET visibility = 'public' WHERE ref = ?").run(url);
  assert.equal((await both(admin)).status, 200);
  assert.match((await both(admin)).body.error, /already/);
  const { id: small } = s.db.prepare('SELECT id FROM copies WHERE from_id = ?').get(id);
  assert.notEqual(small, id);
  const row = await ready(small);
  s.env.COPIER.get = get;
  assert.deepEqual([row.owner_id, row.type], [admin.id, 'video/mp4']);
  assert.ok(row.space === row.file_size && row.space < was.file_size);
  assert.deepEqual([s.row(id).file, s.row(id).state], [was.file, 'ready']);
  assert.ok(s.env.FILMS.files.has(was.file));
  await s.until(() => s.db.prepare('SELECT 1 FROM media WHERE ref = ?').get(row.ref));
  const mine = (await s.json(admin, 'GET', '/api/libraries')).body.media.find((m) => m.copy?.id === small);
  assert.match(mine.name, /under 2 GB/);
  assert.equal((await s.call(admin, 'GET', mine.copy.src)).status, 200);
});

test('a film of any size, at a lower height: as small as it goes, or for every device', skip, async () => {
  const url = serve('height.mkv', another(film['film.mkv']), { type: 'application/octet-stream' });
  const { id } = await save(asha, url);
  const was = await ready(id);
  s.db.prepare("UPDATE media SET visibility = 'public' WHERE ref = ?").run(url);
  const shrink = (who, how) => s.json(who, 'POST', `/api/admin/storage/${id}/shrink`, how);
  assert.equal((await shrink(asha, { height: 720 })).status, 403);
  assert.equal((await shrink(admin, { height: 700 })).status, 400);

  // The test film is 360 high already, so the Copier is told a height below that.
  const { get } = s.env.COPIER;
  const told = [];
  s.env.COPIER.get = (name) => ({ fetch: async (req) => {
    const body = await req.json();
    if (body.picture) { told.push([body.most, body.picture]); body.picture = { ...body.picture, height: 180 }; }
    return get(name).fetch(new Request(req.url, { method: 'POST', body: JSON.stringify(body) }));
  } });
  const most = Math.floor(was.file_size * 0.8);
  const picture = (bytes) => { const { streams } = probe(bytes); return [streams[0].codec_name, streams[0].width, streams[0].height, streams.slice(1).map((x) => x.tags.language)]; };

  assert.equal((await shrink(admin, { height: 480, everywhere: true, keep: true })).status, 200);
  const small = await ready(s.db.prepare('SELECT id FROM copies WHERE from_id = ?').get(id).id);
  assert.match(small.title, /\(480p\)$/);
  assert.deepEqual(picture(s.env.FILMS.files.get(small.file).bytes), ['h264', 320, 180, ['hin', 'eng']]);

  assert.equal((await shrink(admin, { height: 720 })).status, 200);
  const row = await s.until(() => { const r = s.row(id); return r.shrinking === null && r; });
  s.env.COPIER.get = get;
  assert.equal(row.note, null);
  assert.deepEqual(picture(s.env.FILMS.files.get(row.file).bytes), ['av1', 320, 180, ['hin', 'eng']]);
  assert.ok(row.file_size < small.file_size && row.file_size < most, `${row.file_size}, ${small.file_size} of ${was.file_size}`);
  assert.deepEqual(told, [[most, { height: 480, everywhere: true }], [most, { height: 720, everywhere: false }]]);
});
