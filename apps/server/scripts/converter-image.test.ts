import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { filesOf, imageOf, tagOf } from './converter-image.ts';

const TOP = path.join(import.meta.dirname, '../../..');
const DIGEST = `sha256:${'a'.repeat(64)}`;
const account = { id: 'account', token: 'token' };
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

/** Cloudflare: its registry has the image or not, and needs a while to get it ready. */
function cloudflare({ has = true, waits = 0 }) {
  const it = { has, asked: [] as string[] };
  const ask = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    it.asked.push(url);
    if (url.endsWith('/credentials')) return Response.json({ result: { password: 'password' } });
    if (url.endsWith('/image-preparations')) return Response.json({ status: waits-- > 0 ? 'pending' : 'ready' });
    return it.has
      ? new Response(null, { headers: { 'docker-content-digest': DIGEST } })
      : new Response(null, { status: 404 });
  });
  return Object.assign(it, { ask });
}
const address = `registry.cloudflare.com/account/sang-beta-converter@${DIGEST}`;

it('takes the image that is there, without building one', async () => {
  const { ask } = cloudflare({ waits: 2 });
  const make = vi.fn();
  expect(await imageOf(account, { ask, make, pause: 0 })).toBe(address);
  expect(make).not.toHaveBeenCalled();
});

it('builds one that isn’t there yet', async () => {
  const at = cloudflare({ has: false });
  const make = vi.fn(() => {
    at.has = true;
  });
  expect(await imageOf(account, { ask: at.ask, make, tag: '2026-12-abc' })).toBe(address);
  expect(make).toHaveBeenCalledExactlyOnceWith('sang-beta-converter:2026-12-abc');
});

it('says so when it can’t be had', async () => {
  const { ask } = cloudflare({ has: false });
  await expect(imageOf(account, { ask, make: () => {} })).rejects.toThrow('isn’t in the registry');
  const no = async () => new Response(null, { status: 403 });
  await expect(imageOf(account, { ask: no, make: () => {} })).rejects.toThrow('403');
});

it('is another image when something in it changed, or the month did, and else the same', () => {
  const top = mkdtempSync(path.join(tmpdir(), 'converter-'));
  folders.push(top);
  for (const file of filesOf()) cpSync(path.join(TOP, file), path.join(top, file));
  const december = new Date('2026-12-29T12:00:00Z');
  expect(tagOf(december, top)).toBe(tagOf(december));
  expect(tagOf(new Date('2027-01-01T00:00:00Z'), top)).toMatch(/^2027-01-/);
  writeFileSync(path.join(top, 'packages/film-jobs/src/file.ts'), '');
  expect(tagOf(december, top)).not.toBe(tagOf(december));
});
