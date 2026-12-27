// Copies of films in Sang's own storage: when one is made, what comes of it,
// who gets it, and what happens when a link gives up. The real Copier and the
// real converter, with stand-ins for the bucket and the site films come from.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, makeFilms, makeLong, makeStream, probe, skip } from './copies-kit.js';

let s, film, admin, asha, ben, cara;
const link = (name, q = '') => `${s.from}/${name}${q}`;
const serve = (name, bytes, more = {}) => { s.films[name] = { bytes, ...more }; return link(name); };
// The same film with a few of its first bytes changed is another film.
let n = 0;
const another = (bytes) => {
  const b = Buffer.from(bytes);
  if (b.toString('latin1', 4, 8) === 'ftyp') b.writeUInt32BE(++n, 12);      // its "minor version", which nothing reads
  else b.write(`x${String(++n).padStart(6, '0')}`, b.indexOf('Lavf'));
  return b;
};
const save = async (user, url) => (await s.json(user, 'POST', '/api/copies', { link: url })).body.copy;
const ready = (id, state = 'ready') => s.until(() => { const r = s.row(id); return r?.state === state && r; });

before(async () => {
  if (skip.skip) return;
  s = await sang();
  film = makeFilms();
  admin = await s.user('boss');
  asha = await s.user('asha');
  ben = await s.user('ben');
  cara = await s.user('cara');
});
after(async () => { if (s) await s.stop(); });

test('an MKV becomes one MP4 with every language, and the MKV goes', skip, async () => {
  const copy = await save(asha, serve('a.php', film['film.mkv'], { type: 'application/octet-stream' }));
  assert.equal(copy.state, 'copying');
  const row = await ready(copy.id);
  const made = probe(s.env.FILMS.files.get(row.file).bytes);
  assert.deepEqual(made.streams.map((x) => [x.codec_name, x.tags.language]), [['h264', 'und'], ['aac', 'hin'], ['aac', 'eng']]);
  assert.ok(Math.abs(Number(made.format.duration) - 800) < 2);
  assert.equal(row.type, 'video/mp4');
  assert.equal(row.space, s.env.FILMS.files.get(row.file).bytes.length);
  await s.until(() => s.env.FILMS.files.size === 1);
  assert.equal(s.env.FILMS.uploads.size, 0);
  // It's in the Library of whoever saved it, with its copy.
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.media;
  assert.equal(lib[0].copy.state, 'ready');
});

test('a long film, whose index is bigger than a part, becomes an MP4 too', skip, async () => {
  const copy = await save(asha, serve('long.mkv', makeLong(), { type: 'application/octet-stream' }));
  const row = await s.until(() => { const r = s.row(copy.id); return r?.state === 'ready' && r; }, 120_000);
  assert.deepEqual([row.type, row.note], ['video/mp4', null]);
  assert.ok(Math.abs(row.duration - 3600) < 2);
});

test('only signed-in people with its key get a copy, any part of it, or as a file', skip, async () => {
  const copy = await save(asha, serve('b.mp4', film['start.mp4']));
  const row = await ready(copy.id);
  const { body } = await s.json(asha, 'GET', `/api/copies/${copy.id}/${copy.key}`);
  const { src } = body.media;
  assert.equal((await s.call(null, 'GET', src)).status, 401);
  assert.equal((await s.call(ben, 'GET', src.replace(row.key, 'f'.repeat(24)))).status, 404);
  assert.equal((await s.json(ben, 'GET', `/api/copies/${copy.id}/${'f'.repeat(24)}`)).status, 404);
  const some = await s.worker.fetch(new Request(new URL(src, s.env.SANG_PUBLIC_URL), { headers: { Cookie: ben.cookie, Range: 'bytes=100-199' } }), s.env, {});
  assert.equal(some.status, 206);
  assert.equal(some.headers.get('Content-Range'), `bytes 100-199/${film['start.mp4'].length}`);
  assert.deepEqual(Buffer.from(await some.arrayBuffer()), film['start.mp4'].subarray(100, 200));
  const file = await s.call(asha, 'GET', `${src}?save=1`);
  assert.match(file.headers.get('Content-Disposition'), /^attachment; filename="b\.mp4"/);
  assert.equal((await file.arrayBuffer()).byteLength, film['start.mp4'].length);
  // Nothing else in the bucket can be read this way.
  assert.equal((await s.call(asha, 'GET', src.replace(/[^/]+$/, '..%2Fx.mp4'))).status, 404);
});

test('copies stay a day, or a week for trusted people, and trust counts at once', skip, async () => {
  const day = 86_400_000;
  const left = (id) => Math.round((s.row(id).expires_at - Date.now()) / day);
  const bens = (await ready((await save(ben, serve('c1.mp4', another(film['start.mp4'])))).id)).id;
  const boss = (await ready((await save(admin, serve('c2.mp4', another(film['start.mp4'])))).id)).id;
  assert.equal(left(bens), 1);
  assert.equal(left(boss), 7);
  assert.equal((await s.json(ben, 'POST', `/api/admin/users/${ben.id}/trust`, { trusted: true })).status, 403);
  await s.json(admin, 'POST', `/api/admin/users/${ben.id}/trust`, { trusted: true });
  await s.json(admin, 'POST', `/api/admin/users/${ben.id}/trust`, { trusted: true });
  assert.equal(left(bens), 7);
  await s.json(admin, 'POST', `/api/admin/users/${ben.id}/trust`, { trusted: false });
  assert.equal(left(bens), 1);
  await s.json(admin, 'POST', `/api/admin/users/${admin.id}/trust`, { trusted: false });
  assert.equal(left(boss), 7);
});

test('the same film by two links is one copy', skip, async () => {
  const bytes = another(film['start.mp4']);
  const one = await ready((await save(asha, serve('d1.mp4', bytes))).id);
  const two = await save(ben, serve('d2.mp4', bytes));
  await s.until(() => !s.row(two.id));
  const lib = (await s.json(ben, 'GET', '/api/libraries')).body.media;
  assert.equal(lib.find((m) => m.ref.endsWith('d2.mp4')).copy.id, one.id);
  assert.equal([...s.env.FILMS.files.keys()].filter((k) => k.includes(two.id)).length, 0);
});

const room = (id) => s.db.exec(`INSERT INTO rooms (id, name, owner_id, created_at, last_used_at) VALUES ('${id}', '${id}', 2, 1, 1)`);
const count = () => s.db.prepare('SELECT COUNT(*) AS n FROM copies').get().n;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('a link that plays is never copied, however many watch, queue or list it', skip, async () => {
  const url = serve('e.mp4', another(film['start.mp4']));
  room('den');
  const [was, files] = [count(), s.env.FILMS.files.size];
  const people = [asha, ben, cara, admin].map((u) => s.enter('den', u));
  const [a] = people;
  await a.say({ type: 'link', url });
  for (const p of people) { await p.say({ type: 'loading', loading: true, movie: a.state().movie }); await p.say({ type: 'loading', loading: false, movie: a.state().movie }); }
  // Links that end soon, or are signed, are no different.
  await a.say({ type: 'link', url: `${url}?expires=${Math.floor(Date.now() / 1000) + 600}&token=abc` });
  assert.equal((await s.json(ben, 'POST', '/api/play', { link: url })).status, 200);
  await s.json(ben, 'POST', '/api/libraries', { name: 'Later', add: { link: url } });
  await pause(300);
  assert.equal(a.state().media.src, `${url}?expires=${/expires=(\d+)/.exec(a.state().media.src)[1]}&token=abc`);
  assert.equal(count(), was);
  assert.equal(s.env.FILMS.files.size, files);
  assert.equal(s.env.FILMS.uploads.size, 0);
});

test('a link that opens only once is held, and the copy comes from that one opening', skip, async () => {
  const bytes = another(film['start.mp4']);
  const url = serve('once.mp4', bytes, { opens: 1 });
  room('hall');
  const [a, b] = [asha, ben].map((u) => s.enter('hall', u));
  await a.say({ type: 'link', url });
  assert.equal(a.state().media.src, url, 'players go to the link itself');
  assert.equal((await fetch(url)).status, 403, 'which is used up');
  await b.say({ type: 'cant-play', movie: a.state().movie });
  await s.until(() => a.state().media.src.startsWith('/copies/') && a.state().media.copy.state === 'ready');
  assert.equal(b.state().media.src, a.state().media.src);
  assert.ok(s.env.FILMS.files.get(s.row(a.state().media.copy.id).file).bytes.equals(bytes));
});

test('watching solo, a link that opens only once is copied the same way', skip, async () => {
  const bytes = another(film['start.mp4']);
  const url = serve('once-solo.mp4', bytes, { opens: 1 });
  const got = (await s.json(ben, 'POST', '/api/play', { link: url })).body;
  assert.equal(got.media.src, url);
  assert.match(got.hold, /^[a-f0-9]{16}$/);
  const { copy } = (await s.json(ben, 'POST', '/api/copies', { link: url, why: 'unplayable', hold: got.hold })).body;
  assert.equal(copy.id, got.hold);
  const row = await ready(copy.id);
  assert.ok(s.env.FILMS.files.get(row.file).bytes.equals(bytes));
  // Someone else's copy can't be taken for a held link.
  const other = serve('not-held.mp4', another(film['start.mp4']));
  assert.notEqual((await save(cara, other)).id, copy.id);
  assert.notEqual((await s.json(cara, 'POST', '/api/copies', { link: other, hold: copy.id })).body.copy.id, copy.id);
});

test('once a link plays for everyone, or something else is on, Sang lets go of it', skip, async () => {
  const held = () => [...s.env.COPIER.all.values()].filter((o) => o.it.held).length;
  await s.until(() => held() === 0 || true);
  const was = held();
  room('nook');
  const a = s.enter('nook', asha);
  await a.say({ type: 'link', url: serve('n1.mp4', another(film['start.mp4'])) });
  assert.equal(held(), was + 1);
  await a.say({ type: 'link', url: serve('n2.mp4', another(film['start.mp4'])) });
  await s.until(() => held() === was + 1);
  a.room.held.ok = Date.now() - 60_000;
  a.room.watchHold();
  await s.until(() => held() === was);
});

test('a player that gives up later in the film gets a copy too: the link is opened again', skip, async () => {
  const url = serve('late.mp4', another(film['start.mp4']));
  room('loft');
  const a = s.enter('loft', asha);
  await a.say({ type: 'link', url });
  a.room.held.ok = Date.now() - 60_000;
  a.room.watchHold();
  assert.equal(a.room.held, null);
  await a.say({ type: 'cant-play', movie: a.state().movie });
  await s.until(() => a.state().media.src.startsWith('/copies/'));
});

test('a Drive film plays from Drive for any number of people, and a device that errors changes nothing', skip, async () => {
  const id = 'drv'.padEnd(28, '0');
  s.films[id] = { bytes: another(film['start.mp4']) };
  room('attic');
  const was = count();
  const a = s.enter('attic', asha);
  const b = s.enter('attic', ben);
  await b.say({ type: 'pong' });
  await a.say({ type: 'link', url: `https://drive.google.com/file/d/${id}/view` });
  const c = s.enter('attic', cara);
  await c.say({ type: 'pong' });
  await a.say({ type: 'pong' });
  // One device's player gives up on Drive (a rate limit, say): the room stays on Drive.
  await c.say({ type: 'cant-play', movie: a.state().movie });
  await new Promise((r) => { setTimeout(r, 300); });
  assert.equal(a.state().media.kind, 'drive');
  assert.equal(a.state().media.copy, undefined);
  assert.equal(b.state().media.src, a.state().media.src);
  assert.equal(count(), was);
  // Only someone asking for a copy makes one.
  await c.say({ type: 'save-copy', movie: a.state().movie });
  await s.until(() => a.state().media.src.startsWith('/copies/'));
  assert.equal(b.state().media.src, a.state().media.src);
});

test('a device that can’t play the film gets a copy it can', skip, async () => {
  const url = serve('f.mkv', another(film['film.mkv']));
  room('barn');
  const a = s.enter('barn', asha);
  await a.say({ type: 'link', url });
  await a.say({ type: 'loading', loading: true, movie: a.state().movie });
  await a.say({ type: 'cant-play', movie: a.state().movie });
  await s.until(() => a.state().media.src.startsWith('/copies/'));
  assert.equal(a.state().media.type, 'video/mp4');
  assert.equal(a.state().media.prepare, false);
  assert.ok(a.seen.some((m) => m.type === 'copy' && m.movie === a.state().movie), 'and hears how far it is meanwhile');
});

test('a copy still plays when its link is dead', skip, async () => {
  const url = serve('g.mp4', another(film['start.mp4']));
  await ready((await save(ben, url)).id);
  s.films['g.mp4'].refuse = 403;
  assert.match((await s.json(ben, 'POST', '/api/play', { link: url })).body.media.src, /^\/copies\//);
});

test('a dropped connection carries on from where it was', skip, async () => {
  const bytes = another(film['start.mp4']);
  const copy = await save(asha, serve('h.mp4', bytes, { cut: 12_000_000, flaky: true }));
  const row = await ready(copy.id);
  assert.ok(s.env.FILMS.files.get(row.file).bytes.equals(bytes));
  assert.ok(s.asked.some((x) => x.path === '/h.mp4' && x.range === `bytes=${8 * 1024 * 1024}-`));
});

test('a site that can’t start partway is copied too', skip, async () => {
  const bytes = another(film['start.mp4']);
  const row = await ready((await save(asha, serve('i.mp4', bytes, { ranges: false }))).id);
  assert.ok(s.env.FILMS.files.get(row.file).bytes.equals(bytes));
});

test('stopped before ten minutes: cleared, with a plain reason', skip, async () => {
  const copy = await save(asha, serve('j.mkv', another(film['film.mkv']), { cut: 17_000_000 }));
  const row = await ready(copy.id, 'failed');
  assert.match(row.error, /link stopped working/);
  assert.equal(row.space, 0);
  assert.equal([...s.env.FILMS.files.keys()].filter((k) => k.includes(copy.id)).length, 0);
});

for (const kind of ['film.mkv', 'end.mp4']) {
  test(`stopped after ten minutes (${kind}): that much plays, and a new link to the same film finishes it`, skip, async () => {
    const bytes = another(film[kind]);
    room(`k-${kind[0]}`);
    const a = s.enter(`k-${kind[0]}`, asha);
    await a.say({ type: 'link', url: serve(`k-${kind}`, bytes, { cut: Math.floor(bytes.length * 0.95), later: 1500 }) });
    await a.say({ type: 'save-copy', movie: a.state().movie });
    await s.until(() => a.state().media.copy?.state === 'part');
    const { movie, media } = a.state();
    assert.ok(media.copy.until >= 600 && media.copy.until < 790, `${media.copy.until}`);
    assert.match(a.chat().at(-1), /stopped at \d+ min.*paste a new link/);
    const part = probe(s.env.FILMS.files.get(s.row(media.copy.id).file).bytes);
    assert.ok(Math.abs(Number(part.format.duration) - media.copy.until) < 1);
    // Another film's link doesn't carry it on: it starts as itself.
    await a.say({ type: 'link', url: serve('other.mp4', another(film['start.mp4']).subarray(0, 9_000_000)) });
    assert.notEqual(a.state().movie, movie);
    // Back to the film (its own link is dead, but its copy isn't), and on with a new link.
    await a.say({ type: 'link', url: link(`k-${kind}`) });
    assert.equal(a.state().media.src, media.src);
    const now = a.state().movie;
    await a.say({ type: 'link', url: serve(`k2-${kind}`, bytes) });
    assert.equal(a.state().movie, now, 'nobody’s place changes');
    const row = await ready(media.copy.id);
    await s.until(() => a.state().media.copy.state === 'ready');
    assert.equal(a.state().media.src, `/copies/${row.id}/${row.key}/${row.file.split('/').pop()}`);
    const whole = probe(s.env.FILMS.files.get(row.file).bytes);
    assert.ok(Math.abs(Number(whole.format.duration) - 800) < 2);
    const third = s.asked.filter((x) => x.path === `/k2-${kind}` && !/-65535$/.test(x.range));
    assert.equal(third.filter((x) => x.range === 'bytes=0-').length, 1, 'only the look at it starts at the start');
    assert.ok(third.some((x) => Number(/=(\d+)/.exec(x.range)[1]) > 0), 'the rest came from the new link');
    await s.until(() => [...s.env.FILMS.files.keys()].filter((k) => k.includes(row.id)).length === 1);
  });
}

test('YouTube, folders and web pages can’t be copied', skip, async () => {
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', `https://drive.google.com/drive/folders/${'F'.repeat(28)}`, serve('page', Buffer.from(`<!doctype html>${' '.repeat(100)}`), { type: 'text/html' })]) {
    assert.equal((await s.json(asha, 'POST', '/api/copies', { link: url })).status, 400, url);
  }
  assert.equal((await s.json(null, 'POST', '/api/copies', { link: link('b.mp4') })).status, 401);
  assert.equal((await s.call(asha, 'GET', '/api/copy-work/0123456789abcdef/x/in')).status, 404);
});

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

test('a Drive film is saved when someone in the room asks', skip, async () => {
  const id = 'S'.repeat(28);
  s.films[id] = { bytes: another(film['start.mp4']) };
  room('drive-save');
  const a = s.enter('drive-save', asha);
  await a.say({ type: 'link', url: `https://drive.google.com/file/d/${id}/view` });
  assert.equal(a.state().media.kind, 'drive');
  await a.say({ type: 'save-copy', movie: a.state().movie });
  await s.until(() => a.state().media.copy?.state === 'ready');
});

test('the admin makes a finished film smaller: it plays meanwhile, keeps every language, and the big file goes', skip, async () => {
  const url = serve('big.mkv', another(film['film.mkv']), { type: 'application/octet-stream' });
  const { id } = await save(asha, url);
  const was = await ready(id);
  await s.until(() => [...s.env.FILMS.files.keys()].filter((k) => k.includes(id)).length === 1);
  const shrink = (who, to) => s.json(who, 'POST', `/api/admin/storage/${id}/shrink`, { to });
  assert.equal((await shrink(asha, 2)).status, 403);
  assert.equal((await shrink(admin, 5)).status, 400);
  assert.match((await shrink(admin, 2)).body.error, /under 2 GB already/);

  // The test film is small, so it only says it's 14 GB, and fitting it in 2 GB is asked of the Copier as 26 MB.
  const job = { from: { key: was.file, size: was.file_size }, most: 26e6 };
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
  assert.ok(bytes.length < 26e6 && bytes.length < was.file_size, `${bytes.length} of ${was.file_size}`);
  assert.deepEqual([row.file_size, row.space], [bytes.length, bytes.length]);
  const made = probe(bytes);
  assert.deepEqual(made.streams.map((x) => [x.codec_name, x.tags.language]), [['h264', 'und'], ['aac', 'hin'], ['aac', 'eng']]);
  assert.ok(Math.abs(Number(made.format.duration) - 800) < 2);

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
  await start(1e6);                                   // 800 seconds in 1 MB
  let row = await over();
  assert.match(row.note, /too long to fit/);
  assert.deepEqual([row.file, row.state], [was.file, 'ready']);
  assert.match((await s.json(admin, 'GET', '/api/admin/storage')).body.copies.find((c) => c.id === id).error, /too long/);

  await start(26e6);
  assert.equal((await s.json(admin, 'POST', `/api/admin/storage/${id}/shrink`, { to: 0 })).status, 200);
  row = await over();
  assert.deepEqual([row.file, row.state, row.note, row.job], [was.file, 'ready', null, null]);
  assert.ok(s.env.FILMS.files.has(was.file));
  assert.equal(s.env.FILMS.uploads.size, 0);
  // Its container would be gone now. The tests have one converter for all, so let it notice.
  for (;;) {
    const { state } = await (await fetch(`${s.env.SANG_CONVERTER_URL}/status`)).json();
    if (state !== 'running') break;
    await new Promise((r) => { setTimeout(r, 200); });
  }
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
    return get(name).fetch(new Request(req.url, { method: 'POST', body: JSON.stringify(req.url.endsWith('/smaller') ? { ...body, from: { key: was.file, size: was.file_size }, most: 26e6 } : body) }));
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
