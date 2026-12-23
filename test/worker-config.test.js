// The hosted Sang's settings for wrangler: what copies of films need is there
// only when the owner set a bucket up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { configFor } from '../worker/config.mjs';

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
  for (const p of ['/', '/admin', '/admin/storage', '/copies/x/y/film.mp4', '/api/copies', '/rooms/a', '/solo']) assert.ok(reaches(p), p);
});
