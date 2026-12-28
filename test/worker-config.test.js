// The hosted Sang's settings for wrangler: what copies of films need is there
// only when the owner set a bucket up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configFor } from '../worker/config.mjs';
import { converterImage, imageTag } from '../worker/converter-image.mjs';

const example = JSON.parse(fs.readFileSync(new URL('../worker/wrangler.example.jsonc', import.meta.url), 'utf8').replace(/^\/\/.*\n/gm, ''));
const base = { domain: 'sang.test', d1: 'db-id' };

test('without a bucket there’s nothing to pay for: no storage, container or timer', () => {
  const c = configFor(example, base);
  assert.equal(c.d1_databases[0].database_id, 'db-id');
  assert.deepEqual([c.routes[0].pattern, c.vars.SANG_PUBLIC_URL], ['sang.test', 'https://sang.test']);
  assert.deepEqual([c.r2_buckets, c.containers, c.triggers, c.vars.SANG_COPIES_GB], [undefined, undefined, undefined, undefined]);
  assert.deepEqual(c.durable_objects.bindings.map((b) => b.name), ['ROOMS']);
});

test('with a bucket: storage, the converter in the Copier, and the hourly timer', async () => {
  const c = configFor(example, { ...base, bucket: 'my-films', copiesGb: '50' });
  assert.equal(c.r2_buckets[0].bucket_name, 'my-films');
  assert.equal(c.vars.SANG_COPIES_GB, '50');
  assert.equal(configFor(example, { ...base, bucket: 'my-films' }).vars.SANG_COPIES_GB, '100');
  assert.deepEqual(c.triggers.crons, ['0 * * * *']);
  assert.ok(fs.existsSync(new URL(`../worker/${c.containers[0].images.converter.dockerfile}`, import.meta.url)));
  // Every class it names is one the Worker has, made in a migration.
  const worker = fs.readFileSync(new URL('../worker/src/index.js', import.meta.url), 'utf8');
  const made = c.migrations.flatMap((m) => m.new_sqlite_classes);
  for (const name of [...c.durable_objects.bindings, ...c.containers].map((b) => b.class_name)) {
    assert.ok(made.includes(name) && new RegExp(`export .*\\b${name}\\b`).test(worker), name);
  }
});

test('every page and address the Worker answers reaches it', () => {
  const first = configFor(example, base).assets.run_worker_first;
  const reaches = (p) => first.some((r) => (r.endsWith('/*') ? p.startsWith(r.slice(0, -1)) : r === p));
  for (const p of ['/', '/admin', '/admin/storage', '/copies/x/y/film.mp4', '/api/copies', '/rooms/a', '/solo', '/video/abc', '/api/video']) assert.ok(reaches(p), p);
});

test('an image that’s in the registry already is used as it is', () => {
  const image = 'registry.cloudflare.com/a/sang-converter@sha256:1';
  assert.deepEqual(configFor(example, { ...base, bucket: 'my-films', converterImage: image }).containers[0].images, { converter: { image } });
  assert.equal(configFor(example, { ...base, converterImage: image }).containers, undefined);
});

test('the converter’s image has a new name when anything in its folder changes, and each month', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-image-'));
  const december = new Date('2026-12-27T00:00:00Z');
  fs.writeFileSync(path.join(dir, 'Dockerfile'), 'FROM a');
  const was = imageTag(dir, december);
  assert.match(was, /^2026-12-[a-f0-9]{16}$/);
  assert.equal(imageTag(dir, december), was);
  assert.notEqual(imageTag(dir, new Date('2027-01-01T00:00:00Z')), was);
  fs.writeFileSync(path.join(dir, 'Dockerfile'), 'FROM b');
  assert.notEqual(imageTag(dir, december), was);
  fs.rmSync(dir, { recursive: true });
});

test('the converter’s image is built only when the registry doesn’t have it, and used once it’s ready', async () => {
  const digest = `sha256:${'d'.repeat(64)}`;
  const run = async ({ there, states }) => {
    const built = [];
    const get = async (url) => {
      if (url.endsWith('/credentials')) return Response.json({ success: true, result: { password: 'p' } });
      if (url.includes('/manifests/')) return there ? new Response(null, { headers: { 'docker-content-digest': digest } }) : new Response(null, { status: 404 });
      return Response.json({ success: true, result: { status: states.shift(), reason: 'no room' } });
    };
    const image = await converterImage({ account: 'acc', token: 't', tag: 'x', get, wait: 0, build: async (name) => { built.push(name); there = true; } });
    return { image, built };
  };
  const image = `registry.cloudflare.com/acc/sang-converter@${digest}`;
  assert.deepEqual(await run({ there: true, states: ['ready'] }), { image, built: [] });
  assert.deepEqual(await run({ there: false, states: ['pending', 'pending', 'ready'] }), { image, built: ['sang-converter:x'] });
  await assert.rejects(run({ there: true, states: ['error'] }), /no room/);
});
