// The version a deploy gives itself: the date in India, counted from the second one on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateVersion, liveVersion, nextVersion } from '../worker/version.mjs';

const at = (iso) => new Date(iso);

test('the date is India\'s, not the build machine\'s', () => {
  assert.equal(dateVersion(at('2026-12-22T18:29:00Z')), '2026.12.22');
  assert.equal(dateVersion(at('2026-12-22T18:30:00Z')), '2026.12.23');   // midnight there
  assert.equal(dateVersion(at('2027-01-04T06:00:00Z')), '2027.01.04');
});

test('the first of a day has no counter, the next ones do', () => {
  const now = at('2026-12-23T06:00:00Z');
  assert.equal(nextVersion(null, now), '2026.12.23');
  assert.equal(nextVersion('2026.12.22.4', now), '2026.12.23');
  assert.equal(nextVersion('2026.12.23', now), '2026.12.23.2');
  assert.equal(nextVersion('2026.12.23.2', now), '2026.12.23.3');
  assert.equal(nextVersion('2026.12.23.9', now), '2026.12.23.10');
  assert.equal(nextVersion('1.0.0', now), '2026.12.23');
});

test('the live site says what it runs, or that it has no version yet', async () => {
  const say = (status, body) => async (url) => { assert.match(url, /^https:\/\/sang\.example\/version\.json\?/); return new Response(body, { status }); };
  assert.equal(await liveVersion('sang.example', { get: say(200, '{"version":"2026.12.23.2"}') }), '2026.12.23.2');
  assert.equal(await liveVersion('sang.example', { get: say(404, 'Not found') }), null);
});

test('a site that stumbles is asked again; one that stays down is an error', async () => {
  let asked = 0;
  const get = async () => { if (++asked < 3) throw new Error('no answer'); return new Response('{"version":"2026.12.23"}'); };
  assert.equal(await liveVersion('sang.example', { get, wait: 1 }), '2026.12.23');
  assert.equal(asked, 3);
  await assert.rejects(liveVersion('sang.example', { get: async () => new Response('', { status: 503 }), wait: 1 }), /503/);
});
