// Zip links as playlists on the hosted Sang: the zip is read from its end, never
// downloaded; its videos play out of it as they are asked for, and a copy of one
// is made only when someone asks. The real Copier, with stand-ins for the bucket
// and for the site the zip is on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { sang, makeFilms, skip } from './copies-kit.js';
import { parseMediaLink, parseZipEntry, zipEntryRef } from '../sources.js';
import { readZip, ZipError } from '../worker/src/zips.js';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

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
