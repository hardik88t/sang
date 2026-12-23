// Sang's storage for film copies: what's cleared to make room and what never
// is, the clean up, and the admin's page .
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, skip } from './copies-kit.js';
import { makeSpace, tidyCopies } from '../worker/src/copies.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GB = 1e9;
let s, admin, asha, ben;
let n = 0;

before(async () => {
  if (skip.skip) return;
  s = await sang();
  admin = await s.user('boss');
  asha = await s.user('asha');
  ben = await s.user('ben');
  await s.json(admin, 'POST', `/api/admin/users/${ben.id}/trust`, { trusted: true });
});
beforeEach(() => {
  if (!s) return;
  s.db.exec('DELETE FROM copy_links; DELETE FROM copies; DELETE FROM library_items; DELETE FROM media');
  s.env.FILMS.files.clear();
});
after(async () => { if (s) await s.stop(); });

const now = () => Date.now();
/** A copy as it lies in the bucket, `gb` big and `age` hours old. In its owner's Library unless `lost`. */
async function copy({ gb = 1, age = 5, by = asha, state = 'ready', keep = 'auto', expires = now() + DAY, used = now() - age * HOUR, print = null, lost = false, title = `Film ${n + 1}`, extra = null } = {}) {
  const id = String(++n).padStart(16, '0');
  const ref = `https://films.test/${id}.mp4`;
  const at = now() - age * HOUR;
  s.db.prepare(`INSERT INTO copies (id, key, owner_id, title, kind, ref, state, why, space, file, file_size, type, print, keep, created_at, updated_at, used_at, expires_at)
    VALUES (?, 'k', ?, ?, 'link', ?, ?, 'asked', ?, ?, 10, 'video/mp4', ?, ?, ?, ?, ?, ?)`).run(id, by.id, title, ref, state, gb * GB, `films/${id}/film.mp4`, print, keep, at, at, used, expires);
  s.db.prepare("INSERT INTO copy_links (kind, ref, copy_id) VALUES ('link', ?, ?)").run(ref, id);
  if (!lost) await has(by, id);
  for (const f of ['film.mp4', ...(extra ? [extra] : [])]) {
    await s.env.FILMS.put(`films/${id}/${f}`, 'x'.repeat(10));
    s.env.FILMS.files.get(`films/${id}/${f}`).at = new Date(at);
  }
  return id;
}
async function has(user, id) {
  const row = s.row(id);
  const r = await s.json(user, 'POST', '/api/media', { link: row.ref, title: row.title });
  assert.ok(r.status < 300, JSON.stringify(r.body));
}
const left = () => s.db.prepare('SELECT id FROM copies ORDER BY id').all().map((r) => r.id);
const storage = async (user = admin) => (await s.json(user, 'GET', '/api/admin/storage')).body;

test('under half full, only copies past their time go', skip, async () => {
  const old = await copy({ gb: 10, age: 30, expires: now() - HOUR });
  const stays = [await copy({ gb: 20, age: 20 }), await copy({ gb: 20, age: 2 })];
  await tidyCopies(s.env);
  assert.deepEqual(left(), stays);
  assert.equal([...s.env.FILMS.files.keys()].some((k) => k.includes(old)), false, 'and its file with it');
});

test('from half full the oldest untrusted go, and trusted ones stay', skip, async () => {
  const trusted = await copy({ gb: 20, age: 50, by: ben });
  const oldest = await copy({ gb: 15, age: 40 });
  const newer = await copy({ gb: 15, age: 10 });
  const week = await copy({ gb: 10, age: 60, keep: 'week' });
  await tidyCopies(s.env);
  assert.deepEqual(left(), [trusted, newer, week], `${oldest} was the oldest untrusted`);
});

test('from 80 GB the oldest trusted go too, but never a pinned one or one being watched', skip, async () => {
  const forever = await copy({ gb: 40, age: 90, keep: 'forever', expires: null });
  const month = await copy({ gb: 15, age: 80, keep: 'month', expires: now() + 20 * DAY });
  const watched = await copy({ gb: 10, age: 70, by: ben, used: now() - 60_000 });
  const oldTrusted = await copy({ gb: 10, age: 60, by: ben });
  const newTrusted = await copy({ gb: 10, age: 5, by: ben });
  await tidyCopies(s.env);
  assert.deepEqual(left(), [forever, month, watched, newTrusted], `${oldTrusted} was the oldest trusted`);
  const view = await storage();
  assert.deepEqual([view.used / GB, view.limit / GB, view.warn / GB], [75, 100, 80]);
});

test('a full storage takes no new copies, and clears nothing for one that wouldn’t fit', skip, async () => {
  const pinned = await copy({ gb: 95, keep: 'forever', expires: null });
  const small = await copy({ gb: 2 });
  assert.equal(await makeSpace(s.env, 6 * GB), false);
  assert.deepEqual(left(), [pinned, small]);
  s.films['big.mp4'] = { bytes: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(5000)]) };
  s.db.prepare('UPDATE copies SET space = ? WHERE id = ?').run(100 * GB, pinned);
  const res = await s.json(asha, 'POST', '/api/copies', { link: `${s.from}/big.mp4` });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /storage is full/);
});

test('clean up now says what goes and how much comes back, and then takes just that', skip, async () => {
  const keeps = await copy({ gb: 1, age: 9, print: 'same', title: 'One' });
  await copy({ gb: 2, age: 8, print: 'same', title: 'One again' });
  await copy({ gb: 3, age: 40, expires: now() - HOUR, title: 'Late' });
  await copy({ gb: 4, age: 7, lost: true, title: 'Nobody’s' });
  await copy({ gb: 5, age: 6, state: 'copying', expires: null, title: 'Stuck' });
  const making = await copy({ gb: 6, age: 0, state: 'copying', expires: null });
  const pinned = await copy({ gb: 7, age: 90, lost: true, keep: 'forever', expires: null });
  const beside = await copy({ gb: 8, age: 6, extra: 'in.mkv' });
  await s.env.FILMS.put('films/ffffffffffffffff/film.mp4', 'nobody knows this one');
  const look = (await s.json(admin, 'GET', '/api/admin/storage/tidy')).body;
  assert.deepEqual(look.items.map((i) => i.what).sort(), ['duplicate', 'expired', 'half', 'leftover', 'orphan', 'orphan']);
  assert.equal(Math.round(look.bytes / GB), 14);
  assert.equal(left().length, 8, 'looking takes nothing');
  const done = (await s.json(admin, 'POST', '/api/admin/storage/tidy', {})).body;
  assert.equal(done.cleared, 6);
  assert.equal(done.bytes, look.bytes);
  assert.deepEqual(left(), [keeps, making, pinned, beside]);
  // The film added twice still plays, from the copy that stays.
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM copy_links WHERE copy_id = ?').get(keeps).n, 2);
  assert.deepEqual([...s.env.FILMS.files.keys()].filter((k) => !left().some((id) => k === `films/${id}/film.mp4`)), []);
  assert.equal((await s.json(admin, 'GET', '/api/admin/storage/tidy')).body.items.length, 0);
});

test('the nightly sweep does the same by itself; the hourly one only makes room', skip, async () => {
  const lost = await copy({ lost: true });
  await tidyCopies(s.env);
  assert.deepEqual(left(), [lost]);
  await tidyCopies(s.env, { all: true });
  assert.deepEqual(left(), []);
});

test('only the admin opens the storage page or changes a copy', skip, async () => {
  const id = await copy({ by: asha });
  for (const [method, path] of [['GET', ''], ['GET', '/tidy'], ['POST', '/tidy'], ['POST', `/${id}/keep`], ['POST', `/${id}/mine`], ['POST', `/${id}/delete`]]) {
    assert.equal((await s.json(asha, method, `/api/admin/storage${path}`, method === 'POST' ? { for: 'forever' } : undefined)).status, 403, `${method} ${path}`);
  }
  assert.equal((await s.call(null, 'GET', '/api/admin/storage')).status, 401);
  assert.deepEqual(left(), [id]);
});

test('someone’s private film is named for the admin, but has no address and can’t be taken', skip, async () => {
  const id = await copy({ by: asha, title: 'Only mine' });
  await copy({ by: admin, title: 'The admin’s' });
  const { copies } = await storage();
  const theirs = copies.find((c) => c.id === id);
  assert.deepEqual([theirs.title, theirs.private, theirs.src, theirs.by], ['Only mine', true, undefined, 'asha']);
  assert.equal(copies.find((c) => c.id !== id).private, false);
  assert.equal((await s.json(admin, 'POST', `/api/admin/storage/${id}/mine`, {})).status, 400);
  assert.equal((await s.json(asha, 'GET', '/api/admin/storage')).status, 403);
});

test('an episode says which zip it came from and its real size', skip, async () => {
  const id = await copy({ gb: 2.4 });
  s.db.exec(`INSERT INTO zips (id, url, name, files, listed_at) VALUES ('abcdef0123456789', 'https://z.test/s.zip', 'Season one', '[]', 1)`);
  s.db.prepare("UPDATE copies SET ref = 'https://zip.sang.invalid/abcdef0123456789/0/e1.mp4', state = 'converting', size = ? WHERE id = ?").run(1.21 * GB, id);
  const c = (await storage()).copies.find((x) => x.id === id);
  assert.deepEqual([c.zip, c.size, c.bytes], ['Season one', 1.21 * GB, 2.4 * GB]);
});

test('the admin keeps a copy a week, 30 days or for good', skip, async () => {
  const id = await copy();
  const keep = (how) => s.json(admin, 'POST', `/api/admin/storage/${id}/keep`, { for: how });
  for (const [how, days] of [['week', 7], ['month', 30]]) {
    assert.equal((await keep(how)).status, 200);
    assert.equal(Math.round((s.row(id).expires_at - now()) / DAY), days);
  }
  await keep('forever');
  assert.deepEqual([s.row(id).expires_at, s.row(id).keep], [null, 'forever']);
  assert.equal((await keep('ages')).status, 400);
});

test('only in my Library: out of everyone else’s, and the copy is the admin’s', skip, async () => {
  const id = await copy({ by: asha });
  await has(ben, id);
  s.db.exec("UPDATE media SET visibility = 'public'");
  const res = await s.json(admin, 'POST', `/api/admin/storage/${id}/mine`, {});
  assert.equal(res.status, 200);
  assert.deepEqual(s.db.prepare('SELECT DISTINCT owner_id FROM media').all().map((r) => r.owner_id), [admin.id]);
  assert.equal(s.row(id).owner_id, admin.id);
  assert.equal(res.body.copies[0].people, 1);
});

test('delete takes the copy, its files, and the film from every Library', skip, async () => {
  const id = await copy({ by: asha });
  const other = await copy({ by: asha });
  await has(ben, id);
  await has(admin, id);
  const res = await s.json(admin, 'POST', `/api/admin/storage/${id}/delete`, {});
  assert.deepEqual(res.body.copies.map((c) => c.id), [other]);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM media').get().n, 1);
  assert.deepEqual([...s.env.FILMS.files.keys()], [`films/${other}/film.mp4`]);
});
