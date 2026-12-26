// A film for a TV on the hosted Sang (worker/src/cast.js): the TV isn't signed in,
// so its link is good for one film, only while whoever made it may play it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, skip } from './copies-kit.js';

let s, admin, asha, ben;
const bytes = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) & 255));
const drive = (id) => `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=k`;
const DRIVE_ID = 'driveFilmForTheTv00001';
const ask = (user, src) => s.json(user, 'POST', '/api/cast', { src });
const tv = (url, range, method = 'GET') => s.worker.fetch(new Request(url, { method, headers: range ? { Range: range } : {} }), s.env, { waitUntil() {} });

before(async () => {
  if (skip.skip) return;
  s = await sang();
  admin = await s.user('boss');
  asha = await s.user('asha');
  ben = await s.user('ben');
  s.films[DRIVE_ID] = { bytes };
  s.db.prepare(`INSERT INTO copies (id, key, owner_id, title, kind, ref, state, why, file, file_size, type, created_at, updated_at, used_at)
    VALUES ('00112233445566aa', 'aabb', ?, 'Clip', 'link', 'https://films.example/a.mp4', 'ready', 'asked', 'films/00112233445566aa/film.mp4', ?, 'video/mp4', ?, ?, ?)`)
    .run(asha.id, bytes.length, Date.now(), Date.now(), Date.now());
  await s.env.FILMS.put('films/00112233445566aa/film.mp4', bytes);
});
after(async () => { if (s) await s.stop(); });

test('a TV plays a Drive film through Sang, in parts, without signing in', skip, async () => {
  const { status, body } = await ask(asha, drive(DRIVE_ID));
  assert.equal(status, 200);
  assert.equal(body.type, 'video/mp4');
  assert.ok(body.url.startsWith(`${s.env.SANG_PUBLIC_URL}/api/cast/`));
  assert.ok(!body.url.includes('key='), 'the Drive key stays here');
  const part = await tv(body.url, 'bytes=100-199');
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('Content-Range'), `bytes 100-199/${bytes.length}`);
  assert.equal(part.headers.get('Access-Control-Allow-Origin'), '*');
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(100, 200));
  assert.equal(s.env.FILMS.files.size, 1, 'nothing of it is stored');
});

test('a copy plays by its link, and only with its key', skip, async () => {
  const { body } = await ask(asha, '/copies/00112233445566aa/aabb/film.mp4');
  const all = await tv(body.url);
  assert.equal(all.status, 200);
  assert.deepEqual(Buffer.from(await all.arrayBuffer()), bytes);
  assert.equal((await tv(body.url, undefined, 'HEAD')).headers.get('Content-Length'), String(bytes.length));
  assert.equal((await ask(ben, '/copies/00112233445566aa/ffff/film.mp4')).status, 404);
  assert.equal((await ask(admin, '/copies/00112233445566aa/ffff/film.mp4')).status, 404);
});

test('a film in a zip: not for someone who can’t see the zip, the admin included, and it stops when they no longer can', skip, async () => {
  const zipId = '0123456789abcdef';
  s.db.prepare('INSERT INTO zips (id, url, name, files, listed_at, size) VALUES (?, ?, ?, ?, ?, ?)').run(zipId, `${s.from}/pack.zip`, 'Pack', JSON.stringify([{ n: 0, name: 'Clip.mp4', size: 100, csize: 100, method: 0, offset: 0, nl: 8 }]), Date.now(), 1000);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(8, 26);
  s.films['pack.zip'] = { bytes: Buffer.concat([head, Buffer.from('Clip.mp4'), bytes.subarray(0, 900)]) };
  s.db.prepare("INSERT INTO media (id, owner_id, kind, ref, title, visibility, created_at) VALUES ('m1', ?, 'zip', ?, 'Pack', 'private', ?)").run(asha.id, `${s.from}/pack.zip`, Date.now());
  const src = `/api/zip/${zipId}/0/Clip.mp4`;
  assert.equal((await ask(ben, src)).status, 404);
  assert.equal((await ask(admin, src)).status, 404);
  const { status, body } = await ask(asha, src);
  assert.equal(status, 200);
  assert.deepEqual(Buffer.from(await (await tv(body.url, 'bytes=10-19')).arrayBuffer()), bytes.subarray(10, 20));
  s.db.prepare("DELETE FROM media WHERE id = 'm1'").run();
  assert.equal((await tv(body.url)).status, 404);
});

test('nothing else gets a link: signed out, another address, a made-up or old one', skip, async () => {
  assert.equal((await ask(null, drive(DRIVE_ID))).status, 401);
  for (const src of ['https://films.example/a.mp4', '/api/me', '/copies/../api/me', '/api/zip/0123456789abcdef/0/x/../../me', '', `${drive(DRIVE_ID)}`.replace('www.googleapis.com', 'evil.example')]) {
    assert.equal((await ask(asha, src)).status, 400, src);
  }
  assert.equal((await ask(asha, drive('driveFilmThatIsNotThere')).then((r) => r.status)), 400);
  assert.equal((await tv(`${s.env.SANG_PUBLIC_URL}/api/cast/${'a'.repeat(64)}/film`)).status, 404);
  const { body } = await ask(asha, drive(DRIVE_ID));
  assert.equal((await s.call(null, 'POST', new URL(body.url).pathname, {})).status, 405);
  s.db.prepare('UPDATE cast_links SET expires_at = 1').run();
  assert.equal((await tv(body.url)).status, 404);
});

test('signed out everywhere by the admin, their TV stops too', skip, async () => {
  const { body } = await ask(ben, drive(DRIVE_ID));
  assert.equal((await tv(body.url, 'bytes=0-9')).status, 206);
  await s.call(admin, 'POST', `/api/admin/users/${ben.id}/revoke`, {});
  assert.equal((await tv(body.url, 'bytes=0-9')).status, 404);
});
