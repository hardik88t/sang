// Zip links as playlists on the hosted Sang: the zip is read from its end, never
// downloaded; its videos play out of it as they are asked for, and a copy of one
// is made only when someone asks. The real Copier, with stand-ins for the bucket
// and for the site the zip is on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { sang, makeFilms, skip } from './copies-kit.js';
import { parseMediaLink, parseZipEntry, zipEntryRef } from '../sources.js';
import { encodeVideoKey } from '../audio-format.js';
import { readZip, ZipError } from '../worker/src/zips.js';

const crc = (buf) => zlib.crc32(buf);

// A zip file: entries are { name, data, squeeze }. `big`: the sizes and places are in zip64 fields.
function zip(entries, { big = false, comment = '' } = {}) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const raw = e.data ?? Buffer.alloc(0);
    const body = e.squeeze ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.squeeze ? 8 : 0, 8);
    local.writeUInt32LE(crc(raw), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(5, 28);                       // an extra field the central directory doesn't have
    const extra = Buffer.from([0x55, 0x58, 1, 0, 9]);
    parts.push(local, name, extra, body);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(e.squeeze ? 8 : 0, 10);
    cd.writeUInt32LE(crc(raw), 16);
    let more = Buffer.alloc(0);
    if (big) {
      cd.writeUInt32LE(0xffffffff, 20); cd.writeUInt32LE(0xffffffff, 24); cd.writeUInt32LE(0xffffffff, 42);
      more = Buffer.alloc(28);
      more.writeUInt16LE(1, 0); more.writeUInt16LE(24, 2);
      more.writeBigUInt64LE(BigInt(raw.length), 4); more.writeBigUInt64LE(BigInt(body.length), 12); more.writeBigUInt64LE(BigInt(at), 20);
    } else {
      cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt32LE(at, 42);
    }
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(more.length, 30);
    dir.push(cd, name, more);
    at += 30 + name.length + extra.length + body.length;
  }
  const cdBytes = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  const note = Buffer.from(comment);
  end.writeUInt16LE(note.length, 20);
  const tail = [];
  if (big) {
    const z = Buffer.alloc(56);
    z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(44n, 4); z.writeUInt16LE(45, 12); z.writeUInt16LE(45, 14);
    z.writeBigUInt64LE(BigInt(entries.length), 24); z.writeBigUInt64LE(BigInt(entries.length), 32);
    z.writeBigUInt64LE(BigInt(cdBytes.length), 40); z.writeBigUInt64LE(BigInt(at), 48);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(at + cdBytes.length), 8); loc.writeUInt32LE(1, 16);
    tail.push(z, loc);
    end.writeUInt16LE(0xffff, 8); end.writeUInt16LE(0xffff, 10); end.writeUInt32LE(0xffffffff, 12); end.writeUInt32LE(0xffffffff, 16);
  } else {
    end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBytes.length, 12); end.writeUInt32LE(at, 16);
  }
  return Buffer.concat([...parts, cdBytes, ...tail, end, note]);
}

let s, film, admin, asha, ben, pack;
const bytesOf = (n) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 7 + n) & 255));
const E = {
  ep2: bytesOf(3000), ep10: bytesOf(4000), ep1: film_ => film_,
};
const inZip = (more = {}) => [
  { name: 'Show/Show S01E10.mp4', data: E.ep10 },
  { name: 'Show/Show S01E2.mkv', data: E.ep2, squeeze: true },
  { name: 'Show/', data: Buffer.alloc(0) },
  { name: 'Show/notes.txt', data: Buffer.from('not a video') },
  { name: '__MACOSX/Show/._Show S01E2.mkv', data: Buffer.from('junk') },
  { name: 'Show/.hidden.mp4', data: Buffer.from('hidden') },
  ...(more.extra || []),
];
const link = (name) => `${s.from}/${name}`;
const serve = (name, bytes, more = {}) => { s.films[name] = { bytes, ...more }; return link(name); };
const add = async (user, url) => (await s.json(user, 'POST', '/api/media', { link: url }));
const entries = async (user, lib) => (await s.json(user, 'GET', '/api/movies')).body.movies.filter((m) => m.in.some((w) => w.lib === lib)).sort((a, b) => a.in[0].rel.localeCompare(b.in[0].rel, 'en', { numeric: true }));
const get = (user, url, range) => s.worker.fetch(new Request(new URL(url, s.env.SANG_PUBLIC_URL), { headers: { ...(user ? { Cookie: user.cookie } : {}), ...(range ? { Range: range } : {}) } }), s.env, {});

before(async () => {
  if (skip.skip) return;
  s = await sang();
  film = makeFilms();
  admin = await s.user('boss');
  asha = await s.user('asha');
  ben = await s.user('ben');
  pack = serve('pack.zip', zip(inZip()));
});
after(async () => { if (s) await s.stop(); });

test('a link ending in .zip is a zip, and a video in one has an address only Sang answers', () => {
  assert.deepEqual(parseMediaLink('https://files.example/a/pack.ZIP?dl=1'), { kind: 'zip', ref: 'https://files.example/a/pack.ZIP?dl=1' });
  assert.equal(parseMediaLink('https://files.example/a/pack.mp4').kind, 'link');
  assert.equal(parseMediaLink('https://files.example/a/pack.zip.txt').kind, 'link');
  const ref = zipEntryRef('0123456789abcdef', 12, 'Show S01E10.mp4');
  assert.deepEqual(parseZipEntry(ref), { id: '0123456789abcdef', n: 12 });
  assert.equal(parseZipEntry('https://zip.sang.invalid/../x'), null);
  assert.equal(parseZipEntry('https://evil.example/0123456789abcdef/1/a.mp4'), null);
});

test('a zip is read from its end: its videos, in order, without folders, hidden files or other files', skip, async () => {
  for (const big of [false, true]) {
    serve('read.zip', zip(inZip(), { big, comment: 'made by a test' }));
    const got = await readZip({ SANG_PUBLIC_URL: 'http://x' }, link('read.zip'));
    assert.deepEqual(got.files.map((f) => [f.name, f.size, f.method]), [['Show/Show S01E10.mp4', 4000, 0], ['Show/Show S01E2.mkv', 3000, 8]], `big: ${big}`);
  }
  s.films['read.zip'].ranges = false;
  await assert.rejects(readZip({ SANG_PUBLIC_URL: 'http://x' }, link('read.zip')), /part of the zip/);
  serve('empty.zip', zip([{ name: 'a.txt', data: Buffer.from('x') }]));
  await assert.rejects(readZip({ SANG_PUBLIC_URL: 'http://x' }, link('empty.zip')), /no videos/);
  serve('not.zip', Buffer.alloc(500, 1));
  await assert.rejects(readZip({ SANG_PUBLIC_URL: 'http://x' }, link('not.zip')), ZipError);
});

test('adding a zip makes a playlist of its videos, in episode order, and keeps the zip in storage', skip, async () => {
  const done = await add(asha, pack);
  assert.equal(done.status, 201);
  const lib = done.body.libraries.find((l) => l.id === done.body.made);
  assert.equal(lib.name, 'pack');
  assert.equal(lib.items.length, 1);
  assert.deepEqual([lib.items[0].type, lib.items[0].count], ['zip', 2]);
  assert.equal(JSON.stringify(done.body).includes(pack), false, 'the zip’s own link isn’t sent to pages');
  const films = await entries(asha, lib.id);
  assert.deepEqual(films.map((f) => f.name), ['Show S01E2', 'Show S01E10']);
  assert.ok(films.every((f) => parseZipEntry(f.link) && f.path === `url:${f.link}`));
  // The whole zip is copied into storage as it is. These videos are no real films, so none can be
  // copied apart: the zip stays, and they play from it.
  const row = await s.until(() => { const r = s.db.prepare("SELECT * FROM copies WHERE kind = 'zip'").get(); return r?.state === 'ready' && r; });
  assert.deepEqual([row.keep, row.expires_at, row.type], ['forever', null, 'application/zip']);
  assert.deepEqual(s.env.FILMS.files.get(row.file).bytes, zip(inZip()));
  await s.until(() => s.db.prepare("SELECT COUNT(*) AS n FROM copies WHERE kind = 'link' AND state = 'failed'").get().n === 2);
  assert.equal(s.db.prepare("SELECT state FROM copies WHERE kind = 'zip'").get().state, 'ready');
  assert.equal(JSON.stringify((await s.json(asha, 'GET', '/api/libraries')).body).includes('/copies/'), false, 'nobody is handed the zip file');
  // The same link again is the same playlist, and it can't be changed by hand.
  assert.match((await add(asha, pack)).body.error, /already have/);
  assert.equal((await s.json(asha, 'POST', `/api/libraries/${lib.id}`, { remove: lib.items[0].mediaId })).status, 400);
  assert.equal((await s.json(asha, 'POST', `/api/libraries/${lib.id}`, { add: { link: link('x.mp4') } })).status, 400);
});

test('a video plays out of the zip: any part of a stored one, all of a squeezed one, for those who may see it', skip, async () => {
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.libraries[0];
  const [ep2, ep10] = await entries(asha, lib.id);
  const src = (f) => { const at = parseZipEntry(f.link); return `/api/zip/${at.id}/${at.n}/${encodeURIComponent(f.name)}.mp4`; };
  // Through the page's way in: what a player is given.
  const played = (await s.json(asha, 'POST', '/api/play', { link: ep10.link })).body;
  assert.equal(played.media.kind, 'direct');
  assert.equal(played.media.src, src(ep10).replace(/\.mp4$/, '').replace(encodeURIComponent(ep10.name), encodeURIComponent('Show S01E10.mp4')));
  const part = await get(asha, played.media.src, 'bytes=100-1999');
  assert.deepEqual([part.status, part.headers.get('Content-Range'), part.headers.get('Content-Length')], [206, 'bytes 100-1999/4000', '1900']);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), E.ep10.subarray(100, 2000));
  const all = await get(asha, played.media.src);
  assert.deepEqual([all.status, all.headers.get('Accept-Ranges')], [200, 'bytes']);
  assert.deepEqual(Buffer.from(await all.arrayBuffer()), E.ep10);
  const squeezed = await get(asha, (await s.json(asha, 'POST', '/api/play', { link: ep2.link })).body.media.src);
  assert.deepEqual([squeezed.status, squeezed.headers.get('Accept-Ranges')], [200, 'none']);
  assert.deepEqual(Buffer.from(await squeezed.arrayBuffer()), E.ep2);
  // Private: not signed in, another person and even the admin get nothing.
  for (const who of [null, ben, admin]) assert.equal((await get(who, played.media.src)).status, who ? 404 : 401, who?.username);
  // Knowing the address isn't enough: playing it doesn't hand it over either.
  assert.equal((await s.json(ben, 'POST', '/api/play', { link: ep10.link })).status, 400);
  assert.equal((await get(ben, played.media.src, 'bytes=0-9')).status, 404);
  assert.equal((await s.json(ben, 'GET', '/api/libraries')).body.media.length, 0);
  // Watching it doesn't put a second copy of it loose in the Library.
  assert.equal((await s.json(asha, 'GET', '/api/libraries')).body.media.length, 0);
});

test('whoever may see the playlist may play from it, and a pasted zip is no film', skip, async () => {
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.libraries[0];
  const [, ep10] = await entries(asha, lib.id);
  const at = parseZipEntry(ep10.link);
  const url = `/api/zip/${at.id}/${at.n}/x.mp4`;
  assert.equal((await get(ben, url)).status, 404);
  await s.json(asha, 'POST', `/api/libraries/${lib.id}`, { visibility: 'public' });
  assert.equal((await get(ben, url, 'bytes=0-9')).status, 206);
  assert.equal((await entries(ben, lib.id)).length, 2);
  assert.match((await s.json(asha, 'POST', '/api/play', { link: pack })).body.error, /playlist of its own/);
  assert.equal((await get(ben, '/api/zip/0000000000000000/0/x.mp4')).status, 404);
  assert.equal((await get(ben, `/api/zip/${at.id}/99/x.mp4`)).status, 404);
  await s.json(asha, 'POST', `/api/libraries/${lib.id}`, { visibility: 'private' });
});

test('a video’s address alone opens nothing: it plays for those who may see its zip, wherever it was put', skip, async () => {
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.libraries[0];
  const [ep2, ep10] = await entries(asha, lib.id);
  const at = parseZipEntry(ep10.link);
  const url = `/api/zip/${at.id}/${at.n}/x.mp4`;
  const plays = async (who) => (await get(who, url, 'bytes=0-9')).status;
  const share = (visibility) => s.json(asha, 'POST', `/api/libraries/${lib.id}`, { visibility });
  // Someone who isn't let in, and the admin, put the address in their own Library.
  for (const who of [ben, admin]) {
    await add(who, ep10.link);
    assert.equal(await plays(who), 404, who.username);
    assert.equal((await s.json(who, 'POST', '/api/play', { link: ep10.link })).status, 400);
  }
  // Its owner puts it in a second playlist, a public one: it plays from there, and only it does.
  const second = (await s.json(asha, 'POST', '/api/libraries', { name: 'Best of' })).body.made;
  assert.equal((await s.json(asha, 'POST', `/api/libraries/${second}`, { add: { link: ep10.link } })).status, 200);
  assert.equal(await plays(ben), 404, 'still private');
  await s.json(asha, 'POST', `/api/libraries/${second}`, { visibility: 'public' });
  for (const who of [ben, admin]) assert.equal(await plays(who), 206, who.username);
  assert.equal((await s.json(ben, 'POST', '/api/play', { link: ep2.link })).status, 400, 'the zip’s other videos stay private');
  await s.json(asha, 'POST', `/api/libraries/${second}/delete`, {});
  assert.equal(await plays(ben), 404);
  // What someone kept while the zip was public is theirs to play while it stays public.
  await share('public');
  assert.equal(await plays(ben), 206);
  await share('private');
  assert.equal(await plays(ben), 404);
  assert.equal(await plays(asha), 206);
  s.db.prepare("DELETE FROM media WHERE kind = 'link' AND ref = ?").run(ep10.link);
});

test('a zip of real films is unpacked into a copy of each, and the zip goes', skip, async () => {
  const bytes = [film['start.mp4'], film['end.mp4']];
  serve('films.zip', zip([{ name: 'Part 1.mp4', data: bytes[0] }, { name: 'Part 2.mp4', data: bytes[1], squeeze: true }]));
  const made = await add(ben, link('films.zip'));
  const lib = made.body.libraries.find((l) => l.id === made.body.made);
  const [one, two] = await entries(ben, lib.id);
  const cold = await s.json(asha, 'POST', '/api/copies', { link: one.link });
  assert.equal(cold.status, 400, 'someone who can’t see the playlist can’t ask for a copy of its video, or learn its key');
  const zipCopy = s.db.prepare("SELECT id FROM copies WHERE kind = 'zip' AND ref LIKE '%films.zip'").get();
  // Each video gets a copy of its own, kept while the playlist is; then the zip's copy is deleted.
  const films = await s.until(() => {
    const rows = [one, two].map((f) => s.db.prepare("SELECT c.* FROM copies c JOIN copy_links cl ON cl.copy_id = c.id WHERE cl.ref = ?").get(f.link));
    return rows.every((r) => r?.state === 'ready') && rows;
  });
  await s.until(() => !s.db.prepare("SELECT 1 FROM copies WHERE kind = 'zip' AND ref LIKE '%films.zip'").get());
  films.forEach((r, i) => {
    assert.deepEqual([r.keep, r.expires_at], ['forever', null]);
    assert.ok(Buffer.compare(s.env.FILMS.files.get(r.file).bytes, bytes[i]) === 0, `video ${i + 1}`);
  });
  assert.equal([...s.env.FILMS.files.keys()].filter((k) => k.startsWith(`films/${zipCopy.id}/`)).length, 0, 'the zip’s file is deleted from storage');
  // Where a copy is, is told only to those who may play it: not to someone who wrote the address down, or the admin.
  const copyIn = async (who) => {
    const { libraries, media } = (await s.json(who, 'GET', '/api/libraries')).body;
    return [...libraries.flatMap((l) => l.items), ...media].find((m) => m.ref === one.link)?.copy;
  };
  const copyOn = async (who) => (await s.json(who, 'GET', `/api/video?id=${encodeVideoKey(`url:${one.link}`)}`)).body.copy;
  for (const who of [asha, admin]) {
    await add(who, one.link);
    assert.deepEqual([await copyIn(who), await copyOn(who)], [undefined, undefined], who.username);
  }
  assert.ok(await copyOn(ben), 'its owner is told');
  await s.json(ben, 'POST', `/api/libraries/${lib.id}`, { visibility: 'public' });
  for (const who of [asha, admin]) assert.ok(await copyIn(who) && await copyOn(who), who.username);
  await s.json(ben, 'POST', `/api/libraries/${lib.id}`, { visibility: 'private' });
  // They play from their copies now, and the link can go.
  s.films['films.zip'].refuse = 410;
  const played = (await s.json(ben, 'POST', '/api/play', { link: one.link })).body.media;
  assert.match(played.src, /^\/copies\//);
  assert.equal((await get(ben, played.src, 'bytes=0-9')).status, 206);
  // Adding the same zip again needs nothing brought in.
  const again = await s.json(asha, 'POST', '/api/media', { link: link('films.zip') });
  assert.equal(again.status, 400, 'it can’t be listed any more, and says so');
  delete s.films['films.zip'].refuse;
  // Deleting the playlist takes the videos' copies with it.
  assert.equal((await s.json(ben, 'POST', `/api/libraries/${lib.id}/delete`, {})).status, 200);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM copies WHERE ref LIKE '%zip.sang.invalid%' AND state = 'ready'").get().n, 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM media WHERE kind = 'zip' AND owner_id = ?").get(ben.id).n, 0);
});

test('a zip link that stops opening says so, and a playlist keeps its list', skip, async () => {
  s.films['pack.zip'].refuse = 410;
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.libraries[0];
  assert.equal((await entries(asha, lib.id)).length, 2, 'the list is kept');
  assert.equal((await s.json(asha, 'POST', `/api/libraries/${lib.id}/refresh`, {})).status, 200, 'a list that can’t be read again stays as it was');
  assert.match((await add(ben, link('gone.zip'))).body.error, /doesn’t open/);
  delete s.films['pack.zip'].refuse;
  assert.equal((await s.json(asha, 'POST', `/api/libraries/${lib.id}/refresh`, {})).status, 200);
});

test('once the zip is in storage its videos play from there, and the link can go', skip, async () => {
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.libraries[0];
  const [ep2, ep10] = await entries(asha, lib.id);
  s.films['pack.zip'].refuse = 410;
  const src = (await s.json(asha, 'POST', '/api/play', { link: ep10.link })).body.media.src;
  const part = await get(asha, src, 'bytes=100-1999');
  assert.deepEqual([part.status, Buffer.from(await part.arrayBuffer())], [206, E.ep10.subarray(100, 2000)]);
  const squeezed = await get(asha, (await s.json(asha, 'POST', '/api/play', { link: ep2.link })).body.media.src);
  assert.deepEqual(Buffer.from(await squeezed.arrayBuffer()), E.ep2);
  delete s.films['pack.zip'].refuse;
});

test('a zip over the limit is refused, and so is one that’s no zip', skip, async () => {
  s.env.SANG_ZIP_GB = '0.00001';       // 10 KB
  serve('huge.zip', zip([{ name: 'a.mp4', data: bytesOf(20_000) }]));
  assert.match((await add(asha, link('huge.zip'))).body.error, /Sang takes zips up to/);
  s.env.SANG_ZIP_GB = '20';
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM copies WHERE ref LIKE '%huge.zip'").get().n, 0);
  assert.equal((await s.json(asha, 'POST', '/api/copies', { link: pack })).status, 400, 'a zip is copied by adding it, not by asking');
});

// A zip of several parts (PART is 8 MB) of bytes that don't squeeze: no real films, so the zip stays in storage.
const MB = 1024 * 1024;
const big = (mb, seed) => Buffer.from(Uint32Array.from({ length: mb * MB / 4 }, (_, i) => Math.imul(i + seed, 2654435761)).buffer);
const stored = (name) => s.until(() => { const r = s.db.prepare('SELECT * FROM copies WHERE kind = \'zip\' AND ref LIKE ?').get(`%${name}`); return r?.state === 'failed' ? assert.fail(r.error) : r?.state === 'ready' && r; });

test('a zip comes in short requests, and a request that crawls is dropped and asked again', skip, async () => {
  const data = zip([{ name: 'Big/Part 1.mp4', data: big(50, 1) }]);
  const log = [];
  serve('crawl.zip', data, { log, crawl: 2 });
  assert.equal((await add(asha, link('crawl.zip'))).status, 201);
  const row = await stored('crawl.zip');
  assert.ok(Buffer.compare(s.env.FILMS.files.get(row.file).bytes, data) === 0, 'every byte arrived, in order');
  const parts = Math.ceil(data.length / (8 * MB));
  assert.ok(log.filter((r) => r.status === 'slow').length >= 1, 'a slow request was made');
  assert.ok(log.filter((r) => r.status === 206 && r.at >= 8 * MB).length >= parts - 1, 'each part after the first had its own request');
  assert.ok(log.length > parts, 'a dropped request was asked again');
});

test('a host that says slow down is left alone for a while, and not asked again at once', skip, async () => {
  const data = zip([{ name: 'Big/Part 1.mp4', data: big(34, 2) }]);
  const log = [];
  serve('limited.zip', data, { log, tooMany: 3 });
  assert.equal((await add(asha, link('limited.zip'))).status, 201);
  const row = await stored('limited.zip');
  assert.ok(Buffer.compare(s.env.FILMS.files.get(row.file).bytes, data) === 0);
  const limited = log.filter((r) => r.status === 429);
  assert.equal(limited.length, 3, 'only as many as it took to be told');
  // The lanes that started together were told together; whoever asked next waited out a pause first.
  const first = limited[0].t;
  const later = log.filter((r) => r.t > first + 200 && r.at >= 8 * MB);
  assert.ok(later.length > 0);
  assert.ok(later.every((r) => r.t - first >= 300), `no request came sooner than the pause: ${later.map((r) => r.t - first)}`);
});

test('a copy the old code began, one long stream, carries on from the parts it finished', skip, async () => {
  const data = zip([{ name: 'Big/Part 1.mp4', data: big(34, 3) }]);
  // As the old code left it: one stream (the host answers open-ended asks with the whole file), cut after two parts and a bit.
  // The retry has two finished parts and carries on in short requests from the third.
  const log = [];
  serve('old.zip', data, { log, wholeFile: true, cut: 19 * MB, flaky: true, later: 300 });
  assert.equal((await add(asha, link('old.zip'))).status, 201);
  const row = await stored('old.zip');
  assert.ok(Buffer.compare(s.env.FILMS.files.get(row.file).bytes, data) === 0, 'the file is whole');
  const streams = log.filter((r) => r.status === 206 && r.at === 0 || r.status === 'whole');
  const after = log.filter((r) => r.at >= 16 * MB);
  assert.ok(after.length > 0, 'it carried on with the parts that were missing');
  assert.equal(log.filter((r) => r.at > 0 && r.at < 16 * MB).length, 0, 'it never asked again for what had gone in');
  assert.ok(streams.length >= 1);
});

test('a video in a zip that isn’t an MP4 is marked to be made playable on the device, so its sound isn’t lost', skip, async () => {
  const lib = (await s.json(asha, 'GET', '/api/libraries')).body.libraries.find((l) => l.name === 'pack');
  const [mkv, mp4] = await entries(asha, lib.id);
  const media = async (f) => (await s.json(asha, 'POST', '/api/play', { link: f.link })).body.media;
  const a = await media(mkv);
  assert.deepEqual([a.prepare, a.type, a.size], [true, 'video/x-matroska', 3000]);
  assert.match(a.version, /^zip:/);
  assert.equal((await media(mp4)).prepare, undefined, 'an MP4 plays as it is');
});
