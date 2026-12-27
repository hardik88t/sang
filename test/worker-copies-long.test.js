// A copy of a long film (see worker-copies.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, makeLong, skip, LONG_S } from './copies-kit.js';

let s, asha, serve, save;

before(async () => {
  if (skip.skip) return;
  s = await sang();
  ({ serve, save } = s);
  asha = await s.user('asha');
});
after(async () => { if (s) await s.stop(); });

test('a long film, whose index is bigger than a part, becomes an MP4 too', skip, async () => {
  const copy = await save(asha, serve('long.mkv', makeLong(), { type: 'application/octet-stream' }));
  const row = await s.until(() => { const r = s.row(copy.id); return r?.state === 'ready' && r; }, 120_000);
  assert.deepEqual([row.type, row.note], ['video/mp4', null]);
  assert.ok(Math.abs(row.duration - LONG_S) < 2);
  const { bytes } = s.env.FILMS.files.get(row.file);
  let at = 0;
  while (bytes.toString('latin1', at + 4, at + 8) !== 'moov') at += bytes.readUInt32BE(at);
  assert.ok(bytes.readUInt32BE(at) > 5 * 1024 * 1024, 'its index is bigger than a part');
});
