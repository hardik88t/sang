import { env } from 'cloudflare:workers';
import type { Limit } from '@sang/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/core/db.ts';
import type { Env } from '../src/core/env.ts';
import { addressKey } from '../src/limits/address.ts';
import { giveBackTry, sweepAttempts, takeTry, WINDOW } from '../src/limits/attempts.ts';
import { BINDING, checkLimit, PER_MINUTE } from '../src/limits/index.ts';
import config from '../wrangler.jsonc?raw';
import { reset } from './helpers.ts';

afterEach(() => reset());

const db = database(env);
const T = 1_800_000_000_000;
const at = (seconds: number) => T + seconds * 1000;
const home = '203.0.113.7';
/** How many of these tries are let through. */
async function through(tries: readonly (readonly [name: string, address: string])[], now = T) {
  let n = 0;
  for (const [name, address] of tries) if ((await takeTry(db, name, address, now)) === 0) n++;
  return n;
}
const often = (n: number, one: (i: number) => readonly [string, string]) => Array.from({ length: n }, (_, i) => one(i));

describe('addresses', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2::1', '20010db800010002/64'],
    ['2001:db8:1:2:ffff:ffff:ffff:ffff', '20010db800010002/64'],
    ['2001:db8:1:3::1', '20010db800010003/64'],
    ['', 'unknown'],
    ['not:an:address', 'not:an:address'],
  ])('%s counts as %s', (address, key) => expect(addressKey(address)).toBe(key));
});

describe('sign-in tries', () => {
  it('let a few typos through, then ask to wait, and keep their word', async () => {
    for (let i = 0; i < 5; i++) expect(await takeTry(db, 'ana', home, at(i))).toBe(0);
    expect(await takeTry(db, 'ana', home, at(5))).toBe(29_000);
    // Trying meanwhile doesn't make it longer.
    for (let i = 6; i < 20; i++) expect(await takeTry(db, 'ana', home, at(i))).toBe((34 - i) * 1000);
    expect(await takeTry(db, 'ana', home, at(34))).toBe(0);
    // One more, then twice as long.
    expect(await takeTry(db, 'ana', home, at(34))).toBe(60_000);
    expect(await takeTry(db, 'ana', home, at(94))).toBe(0);
    expect(await takeTry(db, 'ana', home, at(94))).toBe(120_000);
  });
  it('start again when the window is over', async () => {
    await through(often(6, () => ['ana', home]));
    expect(await takeTry(db, 'ana', home, T + WINDOW)).toBe(0);
    expect(
      await through(
        often(10, () => ['ana', home]),
        T + WINDOW + 1,
      ),
    ).toBe(4);
  });
  it('leave other names and other homes alone', async () => {
    await through(often(6, () => ['ana', home]));
    expect(await takeTry(db, 'ben', home, T)).toBe(0);
    expect(await takeTry(db, 'ana', '198.51.100.1', T)).toBe(0);
  });
  it('stop one name being tried from everywhere, and one home trying every name', async () => {
    expect(await through(often(30, (i) => ['ana', `198.51.100.${i}`]))).toBe(20);
    expect(await through(often(40, (i) => [`name${i}`, home]))).toBe(30);
  });
  it('count a whole IPv6 home as one', async () => {
    expect(await through(often(10, (i) => ['ana', `2001:db8:1:2::${i}`]))).toBe(5);
  });
  it('made at the same moment do not slip past', async () => {
    const waits = await Promise.all(Array.from({ length: 30 }, () => takeTry(db, 'ana', home, T)));
    expect(waits.filter((wait) => wait === 0)).toHaveLength(5);
  });
  it('are forgotten once the password is right, but not what others tried on the name', async () => {
    await through(often(4, () => ['ana', home]));
    await giveBackTry(db, 'ana', home, T);
    expect(await through(often(10, () => ['ana', home]))).toBe(5);
    await through(often(19, (i) => ['ben', `198.51.100.${i}`]));
    expect(await takeTry(db, 'ben', '192.0.2.99', T)).toBe(0);
    await giveBackTry(db, 'ben', '192.0.2.99', T);
    expect(await through(often(10, (i) => ['ben', `192.0.2.${i}`]))).toBe(1);
  });
  it('are swept when they are over', async () => {
    await takeTry(db, 'ana', home, T);
    await sweepAttempts(db, T + WINDOW);
    expect(await env.DB.prepare('SELECT count(*) n FROM attempts').first('n')).toBe(0);
  });
});

describe('what may be asked for in a minute', () => {
  const asks = (address: string) => new Request('https://sang.test/', { headers: { 'cf-connecting-ip': address } });
  /** Counts as Cloudflare does, for one minute. */
  function counting() {
    const counts = new Map<string, number>();
    const limiter = (limit: number) => ({
      async limit({ key, delta = 1 }: { key: string; delta?: number }) {
        const before = counts.get(key) ?? 0;
        counts.set(key, before + delta);
        return { success: before < limit };
      },
    });
    return Object.fromEntries(
      Object.entries(BINDING).map(([what, name]) => [name, limiter(PER_MINUTE[what as Limit])]),
    ) as unknown as Env;
  }

  it('is the same here as in wrangler.jsonc, each with a count of its own', () => {
    const { ratelimits } = JSON.parse(config.replaceAll(/^\s*\/\/.*$/gm, '')) as {
      ratelimits: { name: string; namespace_id: string; simple: { limit: number; period: number } }[];
    };
    for (const what of Object.keys(PER_MINUTE) as Limit[])
      expect(ratelimits.find((one) => one.name === BINDING[what])?.simple).toEqual({
        limit: PER_MINUTE[what],
        period: 60,
      });
    expect(new Set(ratelimits.map((one) => one.namespace_id)).size).toBe(ratelimits.length);
  });
  it('stops one person, and nobody else', async () => {
    const minute = counting();
    for (let i = 0; i < PER_MINUTE.relay; i++) await checkLimit(minute, 'relay', asks(home), { id: 1 });
    await expect(checkLimit(minute, 'relay', asks(home), { id: 1 })).rejects.toMatchObject({
      code: 'slow_down',
      more: { wait: 60 },
    });
    await checkLimit(minute, 'relay', asks(home), { id: 2 });
  });
  it('counts guesses by address, whoever is signed in', async () => {
    const minute = counting();
    for (let i = 0; i < PER_MINUTE.signIn; i++) await checkLimit(minute, 'signIn', asks('2001:db8::1'), { id: i });
    await expect(checkLimit(minute, 'signIn', asks('2001:db8::2'), null)).rejects.toMatchObject({ code: 'slow_down' });
    await checkLimit(minute, 'signIn', asks('2001:db8:1::2'), null);
  });
  it('counts a heavy request for what it is', async () => {
    const minute = counting();
    await checkLimit(minute, 'lookup', asks(home), { id: 1 }, PER_MINUTE.lookup);
    await expect(checkLimit(minute, 'lookup', asks(home), { id: 1 })).rejects.toMatchObject({ code: 'slow_down' });
  });
});
