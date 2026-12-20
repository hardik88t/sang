// The hosted Sang's pieces that don't need Cloudflare: password hashing and
// the site's switches. (The Worker itself is checked with `npm run worker:dev`.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, checkPassword, ITERATIONS } from '../worker/src/auth.js';
import { siteSwitches } from '../worker/src/room.js';

test('passwords: PBKDF2 with a salt per user, checked in constant time', async () => {
  const h = await hashPassword('correct horse battery');
  assert.equal(h.iterations, ITERATIONS);
  const row = { pass_hash: h.hash, salt: h.salt, iterations: h.iterations };
  assert.equal(await checkPassword('correct horse battery', row), true);
  assert.equal(await checkPassword('correct horse batterY', row), false);
  const again = await hashPassword('correct horse battery');
  assert.notEqual(again.hash, h.hash, 'a fresh salt each time');
});

test('the site\'s switches: defaults, overrides, never uploads', () => {
  const d = siteSwitches({});
  assert.equal(d.videoCalls, true);
  assert.equal(d.uploads, false);
  const s = siteSwitches({ SANG_SWITCHES: '{"videoCalls":false,"maxPeople":4,"uploads":true,"maxPeople2":1,"callMax":99}' });
  assert.equal(s.videoCalls, false);
  assert.equal(s.maxPeople, 4);
  assert.equal(s.uploads, false);
  assert.equal(s.callMax, 4, 'an out-of-range value keeps the default');
  assert.equal(siteSwitches({ SANG_SWITCHES: 'not json' }).chat, true);
});
